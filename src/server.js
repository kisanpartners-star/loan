function formatError(error) {
  const details = error instanceof Error ? error.stack || error.message : String(error);
  return details.replace(/(mongodb(?:\+srv)?:\/\/)[^/\s@]+@/gi, '$1[REDACTED]@');
}

function logError(label, error) {
  console.error(`${label}: ${formatError(error)}`);
}

process.on('uncaughtException', (error) => {
  logError('Uncaught exception', error);
  process.exit(1);
});

process.on('unhandledRejection', (error) => {
  logError('Unhandled rejection', error);
  process.exitCode = 1;
});

const env = require('./config/env');
const connectDB = require('./config/db');
const app = require('./app');

const PORT = process.env.PORT || 3000;

connectDB()
  .then(() => {
    const server = app.listen(PORT, () => {
      console.log(`Banks Zone API listening on ${PORT}`);
    });
    server.on('error', (error) => {
      logError('HTTP server failed to start', error);
      process.exit(1);
    });
  })
  .catch((error) => {
    logError('MongoDB connection failed', error);
    process.exit(1);
  });
