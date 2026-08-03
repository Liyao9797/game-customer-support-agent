# 阿里云香港 ECS 部署说明

适用环境：Ubuntu 22.04、Docker Compose、Nginx、单机 SQLite。公网先使用 HTTP；域名与 HTTPS 在最终上线阶段配置。

## 1. 安装基础软件

在阿里云 Workbench 的 root 终端执行：

```bash
apt-get update
apt-get install -y ca-certificates curl git nginx
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker --version
docker compose version
```

## 2. 获取代码并准备持久化目录

```bash
mkdir -p /opt/game-customer-support-agent/data
git clone --branch codex/v3-online-mvp --single-branch https://github.com/Liyao9797/game-customer-support-agent.git /opt/game-customer-support-agent/app
chown -R 1000:1000 /opt/game-customer-support-agent/data
chmod 700 /opt/game-customer-support-agent/data
cd /opt/game-customer-support-agent/app
cp .env.example .env
chmod 600 .env
```

数据库保存在宿主机 `/opt/game-customer-support-agent/data`，删除或重建容器不会删除该目录。

## 3. 配置环境变量

执行 `nano .env`，按以下结构填写。真实值只保存在服务器，不粘贴到聊天、GitHub或日志：

```dotenv
NODE_ENV=production
PORT=3000
HOST=0.0.0.0
APP_BASE_URL=http://YOUR_SERVER_IP
TZ=Asia/Shanghai
DATABASE_PATH=/app/runtime-data/feedbacks.sqlite
HOST_DATA_PATH=/opt/game-customer-support-agent/data
DATABASE_URL=

FEISHU_APP_ID=
FEISHU_APP_SECRET=
FEISHU_BITABLE_APP_TOKEN=
FEISHU_BITABLE_TABLE_ID=
FEISHU_BOT_WEBHOOK=
FEISHU_BOT_SECRET=
CRON_SECRET=
```

保存后只检查变量名，不输出变量值：

```bash
grep -E '^[A-Z0-9_]+=' .env | cut -d= -f1
docker compose config --quiet
```

## 4. 构建并启动应用

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
```

`docker compose ps` 应显示 `healthy`。Node 仅绑定服务器本机的 `127.0.0.1:3000`，公网不能直接访问3000端口。

## 5. 启用 Nginx 公网入口

```bash
cp deploy/nginx/game-customer-support-agent.conf /etc/nginx/sites-available/game-customer-support-agent
ln -sfn /etc/nginx/sites-available/game-customer-support-agent /etc/nginx/sites-enabled/game-customer-support-agent
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx
curl -fsS http://127.0.0.1/api/health
```

公网检查：

```text
http://YOUR_SERVER_IP/api/health
http://YOUR_SERVER_IP/app/player.html
http://YOUR_SERVER_IP/app/ops.html
```

## 6. 更新、重启与备份

更新代码：

```bash
cd /opt/game-customer-support-agent/app
git pull --ff-only
docker compose up -d --build
```

重启并验证持久化：

```bash
docker compose restart
docker compose ps
```

创建数据库备份：

```bash
docker compose exec support-agent npm run db:backup -- /app/runtime-data/backups/manual.sqlite
```

查看脱敏后的应用日志时，不复制完整外部响应或环境变量：

```bash
docker compose logs --tail=100 support-agent
```

## 7. 故障处理

- `docker compose ps` 不健康：运行 `docker compose logs --tail=100 support-agent`。
- 数据库目录不可写：重新执行 `chown -R 1000:1000 /opt/game-customer-support-agent/data`。
- 公网无法访问：先检查本机 `curl http://127.0.0.1/api/health`，再检查 Nginx 和安全组80端口。
- 飞书未配置：健康检查中的 `feishu_table` 或 `feishu_notification` 为 `false`，检查服务器 `.env` 的变量是否填写完整。

不要删除 `/opt/game-customer-support-agent/data`。释放 ECS 前必须下载 SQLite 备份。
