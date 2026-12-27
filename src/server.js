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
  process.exit(1);
});

const env = require('./config/env');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const app = require('./app');

const PORT = process.env.PORT || 3000;
const DB_RETRY_DELAY_MS = 5000;
let shuttingDown = false;

const server = app.listen(PORT, () => {
  console.log(`HTTP server listening on port ${PORT}`);
});
server.requestTimeout = 30 * 60 * 1000;

server.on('error', (error) => {
  logError('HTTP server failed to start', error);
  process.exit(1);
});

mongoose.connection.on('error', (error) => logError('MongoDB connection error', error));
mongoose.connection.on('disconnected', () => console.error('MongoDB disconnected'));

async function connectWithRetry() {
  while (!shuttingDown) {
    try {
      await connectDB();
      return;
    } catch (error) {
      if (shuttingDown) return;
      logError('MongoDB connection attempt failed; retrying in 5 seconds', error);
      await new Promise((resolve) => setTimeout(resolve, DB_RETRY_DELAY_MS));
    }
  }
}

connectWithRetry();

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down`);

  const forceExit = setTimeout(() => {
    console.error('Graceful shutdown timed out');
    process.exit(1);
  }, 10000);
  forceExit.unref();

  server.close(async (error) => {
    if (error) logError('HTTP server shutdown failed', error);
    try {
      await mongoose.disconnect();
    } catch (disconnectError) {
      logError('MongoDB shutdown failed', disconnectError);
      process.exitCode = 1;
    }
    clearTimeout(forceExit);
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
