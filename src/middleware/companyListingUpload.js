const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

const tempDirectory = path.join(os.tmpdir(), 'waytoloans-company-listings');
const storage = multer.diskStorage({
  destination: (req, file, callback) => {
    fs.mkdir(tempDirectory, { recursive: true }, (error) => callback(error, tempDirectory));
  },
  filename: (req, file, callback) => callback(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}.xlsx`),
});
const fileFilter = (req, file, callback) => {
  if (path.extname(file.originalname).toLowerCase() !== '.xlsx') {
    return callback(new ApiError(422, 'Upload an .xlsx Excel workbook'));
  }
  callback(null, true);
};

module.exports = multer({
  storage,
  fileFilter,
  limits: { files: 1, fields: 3 },
});
