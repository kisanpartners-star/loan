const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const { importCompanyWorkbook } = require('../src/services/companyListingExcelImport');

test('streams company name and category from all sheets and ignores other columns', async () => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'company-listing-import-'));
  const filePath = path.join(directory, 'companies.xlsx');
  try {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Cover').addRow(['Notes and instructions']);
    const first = workbook.addWorksheet('Bank A');
    first.addRow(['Company Name', 'Category', 'GSTIN', 'Phone']);
    first.addRow(['Acme Technologies', 'A', 'GST-1', '9999999999']);
    first.addRow(['', '', 'GST-2', '8888888888']);
    const second = workbook.addWorksheet('Bank B');
    second.addRow(['compnay_name', 'company_catgory', 'Other data']);
    second.addRow(['Northstar Foods', 'B', 'Ignored']);
    const third = workbook.addWorksheet('Bank C');
    third.addRow(['Name', 'Catgory']);
    third.addRow(['Evergreen Traders', 'C']);
    await workbook.xlsx.writeFile(filePath);

    const rows = [];
    const result = await importCompanyWorkbook(filePath, 'listing-id', 'import-id', async (batch) => rows.push(...batch));

    assert.deepEqual(result, { companyCount: 3, skippedRows: 0, importedSheets: 3 });
    assert.deepEqual(rows.map(({ companyName, category }) => ({ companyName, category })), [
      { companyName: 'Acme Technologies', category: 'A' },
      { companyName: 'Northstar Foods', category: 'B' },
      { companyName: 'Evergreen Traders', category: 'C' },
    ]);
    assert.ok(rows.every((row) => row.listingId === 'listing-id' && row.importId === 'import-id'));
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
});

test('flushes imported rows in bounded batches', async () => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'company-listing-batches-'));
  const filePath = path.join(directory, 'companies.xlsx');
  try {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Companies');
    sheet.addRow(['Name', 'Cat']);
    for (let index = 0; index < 1001; index += 1) sheet.addRow([`Company ${index}`, 'A']);
    await workbook.xlsx.writeFile(filePath);

    const batchSizes = [];
    const result = await importCompanyWorkbook(filePath, 'listing-id', 'import-id', async (batch) => batchSizes.push(batch.length));

    assert.equal(result.companyCount, 1001);
    assert.deepEqual(batchSizes, [1000, 1]);
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
});
