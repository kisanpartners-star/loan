const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { Readable } = require('stream');
const ExcelJS = require('exceljs');
const unzipper = require('unzipper');
const WorkbookXform = require('exceljs/lib/xlsx/xform/book/workbook-xform');
const normalize = require('../utils/companyNameMatch').normalize;

const MAX_ROWS = 10_000_000;
const BATCH_SIZE = 1000;
const SHARED_STRING_BLOCK_SIZE = 256;
const companyHeaders = new Set(['name', 'companyname', 'compnayname', 'company', 'employername', 'organization', 'organisation', 'entityname']);
const categoryHeaders = new Set(['category', 'catgory', 'cat', 'companycategory', 'companycatgory', 'employeecategory']);
const headerKey = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z]/g, '');

const writeChunk = async (stream, buffer) => {
  if (!stream.write(buffer)) await once(stream, 'drain');
};

const readExact = async (file, length, position) => {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const result = await file.read(buffer, offset, length - offset, position + offset);
    if (!result.bytesRead) throw new Error('Unexpected end of temporary Excel import data.');
    offset += result.bytesRead;
  }
  return buffer;
};

const sharedStringText = (value) => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value?.richText)) return value.richText.map((part) => part.text || '').join('');
  return '';
};

class SharedStringStore {
  constructor(filePath) {
    this.stringsPath = `${filePath}.shared-strings`;
    this.offsetsPath = `${filePath}.shared-string-offsets`;
    this.stringWriter = fs.createWriteStream(this.stringsPath, { flags: 'wx' });
    this.offsetWriter = fs.createWriteStream(this.offsetsPath, { flags: 'wx' });
    this.offsetBuffer = Buffer.allocUnsafe(SHARED_STRING_BLOCK_SIZE * 8);
    this.offsetBytes = 0;
    this.stringBytes = 0;
    this.count = 0;
    this.finished = false;
    this.cache = new Map();
  }

  async add(index, value) {
    if (index !== this.count) throw new Error('The Excel workbook has an invalid shared-string table.');
    const text = Buffer.from(sharedStringText(value), 'utf8');
    const record = Buffer.allocUnsafe(text.length + 4);
    record.writeUInt32LE(text.length, 0);
    text.copy(record, 4);

    this.offsetBuffer.writeBigUInt64LE(BigInt(this.stringBytes), this.offsetBytes);
    this.offsetBytes += 8;
    if (this.offsetBytes === this.offsetBuffer.length) {
      await writeChunk(this.offsetWriter, this.offsetBuffer);
      this.offsetBuffer = Buffer.allocUnsafe(SHARED_STRING_BLOCK_SIZE * 8);
      this.offsetBytes = 0;
    }
    await writeChunk(this.stringWriter, record);
    this.stringBytes += record.length;
    this.count += 1;
  }

  async finish() {
    if (this.finished) return;
    if (this.offsetBytes) await writeChunk(this.offsetWriter, this.offsetBuffer.subarray(0, this.offsetBytes));
    const stringDone = once(this.stringWriter, 'finish');
    const offsetsDone = once(this.offsetWriter, 'finish');
    this.stringWriter.end();
    this.offsetWriter.end();
    await Promise.all([stringDone, offsetsDone]);
    this.stringFile = await fs.promises.open(this.stringsPath, 'r');
    this.offsetFile = await fs.promises.open(this.offsetsPath, 'r');
    this.finished = true;
  }

  async readBlock(blockNumber) {
    const firstIndex = blockNumber * SHARED_STRING_BLOCK_SIZE;
    const count = Math.min(SHARED_STRING_BLOCK_SIZE, this.count - firstIndex);
    const offsets = await readExact(this.offsetFile, count * 8, firstIndex * 8);
    const start = Number(offsets.readBigUInt64LE(0));
    const end = firstIndex + count < this.count
      ? Number((await readExact(this.offsetFile, 8, (firstIndex + count) * 8)).readBigUInt64LE(0))
      : this.stringBytes;
    const contents = await readExact(this.stringFile, end - start, start);
    const values = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      const length = contents.readUInt32LE(cursor);
      values.push(contents.toString('utf8', cursor + 4, cursor + 4 + length));
      cursor += 4 + length;
    }
    return values;
  }

  async get(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.count) return '';
    const blockNumber = Math.floor(index / SHARED_STRING_BLOCK_SIZE);
    let values = this.cache.get(blockNumber);
    if (!values) {
      values = await this.readBlock(blockNumber);
      this.cache.set(blockNumber, values);
      if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
    } else {
      this.cache.delete(blockNumber);
      this.cache.set(blockNumber, values);
    }
    return values[index % SHARED_STRING_BLOCK_SIZE];
  }

  async dispose() {
    if (!this.finished) {
      const closeWriter = (writer) => new Promise((resolve) => {
        if (writer.closed) return resolve();
        writer.once('close', resolve);
        writer.destroy();
      });
      await Promise.all([closeWriter(this.stringWriter), closeWriter(this.offsetWriter)]);
    }
    await Promise.all([this.stringFile?.close(), this.offsetFile?.close()]);
    for (const filePath of [this.stringsPath, this.offsetsPath]) {
      try {
        await fs.promises.unlink(filePath);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('Excel shared-string cleanup failed:', error.message);
      }
    }
  }
}

const valueText = async (value, sharedStrings) => {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (!value || typeof value !== 'object') return '';
  if (Object.prototype.hasOwnProperty.call(value, 'sharedString')) return sharedStrings.get(value.sharedString);
  if (Array.isArray(value.richText)) return value.richText.map((part) => part.text || '').join('');
  if (Object.prototype.hasOwnProperty.call(value, 'result')) return valueText(value.result, sharedStrings);
  return '';
};
const cellText = async (row, index, sharedStrings) => (await valueText(row.getCell(index).value, sharedStrings)).trim();

const searchPrefixes = (companyName) => {
  const prefixes = new Set();
  for (const word of String(companyName).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    for (let length = 1; length <= Math.min(5, word.length); length += 1) prefixes.add(word.slice(0, length));
  }
  return [...prefixes];
};

const findHeader = async (row, sharedStrings) => {
  let companyIndex = -1;
  let categoryIndex = -1;
  for (let index = 1; index <= row.cellCount; index += 1) {
    const key = headerKey(await cellText(row, index, sharedStrings));
    if (companyIndex < 0 && companyHeaders.has(key)) companyIndex = index;
    if (categoryIndex < 0 && categoryHeaders.has(key)) categoryIndex = index;
  }
  return companyIndex >= 0 && categoryIndex >= 0 && companyIndex !== categoryIndex
    ? { companyIndex, categoryIndex }
    : null;
};

async function importCompanyWorkbook(filePath, listingId, importId, persistBatch) {
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(filePath, {
    sharedStrings: 'emit',
    hyperlinks: 'ignore',
    styles: 'ignore',
    worksheets: 'emit',
  });
  const sharedStrings = new SharedStringStore(filePath);
  let companyCount = 0;
  let skippedRows = 0;
  let batch = [];
  let importedSheets = 0;
  let sharedStringsFinished = false;

  const flush = async () => {
    if (!batch.length) return;
    await persistBatch(batch);
    batch = [];
  };

  const addRow = async (row, columns) => {
    const companyName = await cellText(row, columns.companyIndex, sharedStrings);
    const category = await cellText(row, columns.categoryIndex, sharedStrings);
    if (!companyName && !category) return;
    if (!companyName || !category || companyName.length > 200 || category.length > 120) {
      skippedRows += 1;
      return;
    }
    companyCount += 1;
    if (companyCount > MAX_ROWS) {
      const error = new Error(`Excel files can contain at most ${MAX_ROWS.toLocaleString()} complete company rows across all sheets.`);
      error.status = 422;
      error.isOperational = true;
      throw error;
    }
    batch.push({
      listingId,
      importId,
      companyName,
      category,
      normalizedName: normalize(companyName),
      searchPrefixes: searchPrefixes(companyName),
    });
    if (batch.length >= BATCH_SIZE) await flush();
  };

  const importWorksheet = async (worksheet) => {
    const bufferedRows = [];
    let columns = null;
    let searchedHeader = false;
    for await (const row of worksheet) {
      if (!searchedHeader) {
        bufferedRows.push(row);
        if (bufferedRows.length <= 20) columns = await findHeader(row, sharedStrings);
        if (!columns && bufferedRows.length < 20) continue;
        searchedHeader = true;
        if (!columns) {
          bufferedRows.length = 0;
          continue;
        }
        importedSheets += 1;
        const headerRowNumber = row.number;
        for (const buffered of bufferedRows) {
          if (buffered.number > headerRowNumber) await addRow(buffered, columns);
        }
        bufferedRows.length = 0;
        continue;
      }
      if (columns) await addRow(row, columns);
    }
  };

  try {
    const archive = await unzipper.Open.file(filePath);
    const workbookXml = archive.files.find((entry) => entry.path === 'xl/workbook.xml');
    if (!workbookXml) {
      const error = new Error('The uploaded file is not a valid Excel workbook.');
      error.status = 422;
      error.isOperational = true;
      throw error;
    }
    const workbookXform = new WorkbookXform();
    await workbookXform.parseStream(Readable.from([await workbookXml.buffer()]));
    workbook.model = workbookXform.model;

    for await (const item of workbook.parse()) {
      if (Number.isInteger(item.index) && Object.prototype.hasOwnProperty.call(item, 'text')) {
        await sharedStrings.add(item.index, item.text);
      } else if (item.eventType === 'shared-strings') {
        await sharedStrings.add(item.value.index, item.value.text);
      } else if (item.eventType === 'worksheet') {
        await sharedStrings.finish();
        sharedStringsFinished = true;
        await importWorksheet(item.value);
      }
    }
    await sharedStrings.finish();
    sharedStringsFinished = true;
    await flush();
    if (!importedSheets || !companyCount) {
      const error = new Error('No complete company name and category rows were found in the workbook.');
      error.status = 422;
      error.isOperational = true;
      throw error;
    }
    return { companyCount, skippedRows, importedSheets };
  } finally {
    if (!sharedStringsFinished) {
      try {
        await sharedStrings.finish();
      } catch (error) {
        console.error('Excel shared-string writer shutdown failed:', error.message);
      }
    }
    await sharedStrings.dispose();
  }
}

module.exports = { importCompanyWorkbook, MAX_ROWS, BATCH_SIZE, searchPrefixes };
