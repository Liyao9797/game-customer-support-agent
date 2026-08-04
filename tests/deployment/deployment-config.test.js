const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..', '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

test('Docker image runs the Node service as a non-root user', () => {
  const dockerfile = read('Dockerfile');

  assert.match(dockerfile, /FROM node:22-bookworm-slim/);
  assert.match(dockerfile, /apt-get install[^\n]*python3[^\n]*make[^\n]*g\+\+/);
  assert.match(dockerfile, /npm ci --omit=dev/);
  assert.match(dockerfile, /USER node/);
  assert.match(dockerfile, /CMD \["npm", "start"\]/);
});

test('Compose keeps Node private and persists SQLite on the host', () => {
  const compose = read('compose.yaml');

  assert.match(compose, /127\.0\.0\.1:3000:3000/);
  assert.match(compose, /HOST_DATA_PATH/);
  assert.match(compose, /\/app\/runtime-data/);
  assert.match(compose, /healthcheck:/);
  assert.match(compose, /restart: unless-stopped/);
});

test('Nginx exposes the app through the standard HTTP port', () => {
  const nginx = read('deploy/nginx/game-customer-support-agent.conf');

  assert.match(nginx, /listen 80/);
  assert.match(nginx, /proxy_pass http:\/\/127\.0\.0\.1:3000/);
  assert.match(nginx, /proxy_set_header Host \$host/);
});

test('Docker context excludes credentials runtime data and repository history', () => {
  const dockerignore = read('.dockerignore');

  for (const entry of ['.env', '.git', 'node_modules', 'runtime-data', '*.sqlite']) {
    assert.equal(dockerignore.includes(entry), true, `${entry} must be ignored`);
  }
});

test('ECS cron triggers the single scheduled report dispatcher at 19:30 Beijing time', () => {
  const cron = read('deploy/cron/game-customer-support-agent-reports');

  assert.match(cron, /^CRON_TZ=Asia\/Shanghai/m);
  assert.match(cron, /^30 19 \* \* \* root /m);
  assert.match(cron, /cd \/opt\/game-customer-support-agent\/app/);
  assert.match(cron, /docker compose exec -T support-agent npm run feishu:scheduled-report/);
});
