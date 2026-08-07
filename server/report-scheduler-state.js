const fs = require('node:fs');
const path = require('node:path');

function schedulerFlagPath(databasePath) {
  return path.join(path.dirname(path.resolve(databasePath)), 'report-scheduler.enabled');
}

function isSchedulerEnabled(databasePath) {
  return fs.existsSync(schedulerFlagPath(databasePath));
}

module.exports = {
  isSchedulerEnabled,
  schedulerFlagPath,
};
