# bean-engine-be Ubuntu 部署命令清单

适用全新初始化的 Ubuntu 20.04 / 22.04 / 24.04，按顺序手动复制执行即可。

默认应用目录为 `/home/ecs-user/bean-engine-be`（前端项目在 `/home/ecs-user/bean-engine-fe`，本文档只覆盖后端部署）。

---

## 1. 系统更新与基础依赖（含 git）

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl wget ca-certificates build-essential python3 make g++ unzip zip htop vim tmux
sudo timedatectl set-timezone Asia/Shanghai
```

## 2. git 配置：保存账号密码，避免每次输入

```bash
git config --global credential.helper store
```

> 配置后第一次 `git clone/pull` 时输入一次用户名密码（或 token），之后会自动保存在 `~/.git-credentials`，不再询问。
> 如果仓库是 SSH 方式（`git@...`），则不需要这一步，改用 `ssh-keygen` 配置公钥。

同时设置提交身份（部分 git 操作需要）：

```bash
git config --global user.name "你的名字"
git config --global user.email "你的邮箱"
```

## 3. 用 nvm 安装 Node.js 26

### 3.1 安装 nvm（国内镜像版，官方源被墙时报 curl (35) 错误）

```bash
git clone https://gitee.com/mirrors/nvm.git ~/.nvm
cat >> ~/.bashrc <<'EOF'
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
export NVM_NODEJS_ORG_MIRROR=https://npmmirror.com/mirrors/node
EOF
source ~/.bashrc
nvm -v
```

> 若 gitee 也失败，可换官方安装方式：`curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash`

### 3.2 安装 Node 26

```bash
nvm install 26
nvm alias default 26
node -v && npm -v
```

> nvm 安装的 node 在用户目录下（`~/.nvm`），后续切版本只需 `nvm install <版本>` / `nvm use <版本>`。
> 注意：pm2 开机自启（第 10 步）依赖当前用户的 nvm 环境，`pm2 startup` 生成命令时按提示执行即可。

### 3.3 设置 npm 国内镜像（加速后续装包）

```bash
npm config set registry https://registry.npmmirror.com
```

## 4. 安装 yarn 和 pm2

```bash
npm install -g yarn pm2
yarn config set registry https://registry.npmmirror.com
yarn -v && pm2 -v
```

## 5. 安装 Chromium 运行库（puppeteer/playwright 需要）

```bash
# Ubuntu 24.04 (Noble) 及以上版本执行:
sudo apt install -y libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 \
  libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
  libgbm1 libasound2t64 libpango-1.0-0 libcairo2 libatspi2.0-0 libxshmfence1 \
  fonts-liberation fonts-noto-cjk xvfb

# Ubuntu 20.04 / 22.04 执行:
# sudo apt install -y libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 \
#   libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
#   libgbm1 libasound2 libpango-1.0-0 libcairo2 libatspi2.0-0 libxshmfence1 \
#   fonts-liberation fonts-noto-cjk xvfb
```

> 区别只在包名后缀：24.04 起带 `-t64`。判断系统版本：`lsb_release -rs`
> 省事的做法：让 puppeteer 自己装，`npx puppeteer browsers install chrome` 会自动补齐缺失依赖。

## 6. 拉取代码

```bash
mkdir -p ~/bean-engine-be
git clone -b main <你的仓库地址> ~/bean-engine-be
```

> 已 clone 过则更新：`cd ~/bean-engine-be && git pull`

## 7. 上传 .env

从本地上传 `.env` 到服务器（本地机器执行）：

```bash
scp .env ecs-user@服务器IP:/home/ecs-user/bean-engine-be/.env
```

服务器上收紧权限：

```bash
chmod 600 ~/bean-engine-be/.env
```

## 8. 安装和配置 PostgreSQL

### 8.1 安装并启动

```bash
sudo apt install -y postgresql postgresql-contrib
sudo systemctl enable --now postgresql
sudo systemctl status postgresql   # 确认 active (running)
```

### 8.2 给默认账号 postgres 设置密码

```bash
# 密码含 ! & # 等特殊字符时, 双引号里的 ! 会触发 bash 历史扩展报 "event not found"
# 用 heredoc 方式执行, 原样传递不解析:
sudo -u postgres psql <<'EOF'
ALTER USER postgres WITH PASSWORD '你的密码';
EOF

# 或先关闭历史扩展, 再执行原命令:
set +H
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD '你的密码';"
```

验证本地能连（密码中的 `!` `#` `&` 等字符在连接串里要做 URL 编码）：

```bash
psql "postgresql://postgres:URL编码后的密码@localhost:5432/postgres" -c "\l"
```

### 8.3 （可选）允许远程访问

只有当后端不在本机、或其他机器需要连这个库时才需要：

```bash
# 1. 监听所有地址
sudo sed -i "s/^#listen_addresses = 'localhost'/listen_addresses = '*'/" /etc/postgresql/*/main/postgresql.conf

# 2. 允许密码登录(加入 pg_hba.conf 末尾)
echo "host all all 0.0.0.0/0 scram-sha-256" | sudo tee -a /etc/postgresql/*/main/pg_hba.conf

# 3. 重启生效
sudo systemctl restart postgresql

# 4. 如启用了 ufw 防火墙, 放行端口(强烈建议限定来源IP, 不要对全网开放)
sudo ufw allow from <允许的IP> to any port 5432
```

### 8.4 修改 .env 指向本地库

```bash
vim ~/bean-engine-be/.env
```

把 `DATABASE_URL` 改为（密码含 `!` `#` `&` 时需 URL 编码：`!`→`%21`、`#`→`%23`、`&`→`%26`）：

```bash
# 示例: 密码 Abc!123#xyz&456 编码后为 Abc%21123%23xyz%26456 (请替换为你的真实密码)
DATABASE_URL="postgresql://postgres:<URL编码后的密码>@localhost:5432/postgres?schema=public"
```

> 数据将存到本机；如果仍要继续用原来的远程库（47.241.1.26），跳过第 8 步、保留原 `DATABASE_URL` 即可。

## 9. 安装依赖并构建

```bash
cd ~/bean-engine-be
NODE_ENV=production yarn install --frozen-lockfile
yarn prisma:gen
yarn prisma:push
yarn build
```

> `prisma:push` 会同步表结构到 `DATABASE_URL` 指向的 PostgreSQL，需保证可连通。

## 10. pm2 启动与开机自启

```bash
cd ~/bean-engine-be
pm2 start npm --name bean-be -- run start:prod
pm2 save
pm2 startup systemd -u $USER
# 执行上一条命令后终端会输出一条 sudo ... 命令，复制粘贴执行它即可完成开机自启
```

## 11. 验证

```bash
pm2 status
curl -I http://127.0.0.1:3000/
pm2 logs bean-be   # 报错时看日志
```

---

## 常用运维命令

```bash
pm2 restart bean-be   # 重启
pm2 stop bean-be      # 停止
pm2 monit             # 实时监控
```

## 后续更新代码

```bash
cd ~/bean-engine-be && git pull && yarn install && yarn build && pm2 restart bean-be
```

---

# 数据库备份与恢复

把下面命令里的 `密码` 换成实际的 postgres 密码，或先设个变量省事：

```bash
export PG_URL="postgresql://postgres:你的密码@localhost:5432/postgres"
mkdir -p ~/db-backups
```

## 备份

```bash
# 单次手动备份 (自定义压缩格式, 恢复最快)
pg_dump "$PG_URL" -Fc -f ~/db-backups/bean_$(date +%Y%m%d_%H%M%S).dump

# 纯 SQL 文本格式 (可直接编辑/跨大版本导入)
pg_dump "$PG_URL" -s        # 只导表结构
pg_dump "$PG_URL" --data-only   # 只导数据
```

## 定时自动备份（每天凌晨 3 点，保留 14 天）

```bash
crontab -e
```

加入以下行：

```cron
0 3 * * * pg_dump "postgresql://postgres:你的密码@localhost:5432/postgres" -Fc -f /home/ecs-user/db-backups/bean_$(date +\%Y\%m\%d).dump && find /home/ecs-user/db-backups -name "*.dump" -mtime +14 -delete
```

> crontab 里 `%` 必须转义为 `\%`，上面已处理好。查看已配置任务：`crontab -l`

## 恢复 / 导入

```bash
# 从 .dump 压缩备份恢复 (先确认目标库连接串)
pg_restore --clean --if-exists -d "$PG_URL" ~/db-backups/bean_20260101_030000.dump

# 从 .sql 文本备份恢复
psql "$PG_URL" -f backup.sql
```

> - `--clean --if-exists` 会先删掉已存在的表再导入（覆盖式恢复），执行前确认没有业务在写库。
> - 如要导入到**另一个**库，把 `$PG_URL` 换成目标库连接串即可，例如导入刚装的本地库前先从远程库导出：
>   `pg_dump "postgresql://postgres:原密码@47.241.1.26:5432/postgres" -Fc -f ~/db-backups/remote_$(date +%Y%m%d).dump`

## 备份文件迁移到其他机器（可选）

```bash
# 从其他机器拉取备份文件到本地 (本机执行)
scp ecs-user@服务器IP:/home/ecs-user/db-backups/bean_20260101.dump ./
```

---

# 前端部署（bean-engine-fe）

前端为 Angular 17 纯静态构建，产物在 `dist/bean-engine-fe`，用 Nginx 托管即可，不需要 pm2/node 常驻。
依赖的 Node/yarn/nvm 后端步骤（3、4）已装好，直接从这里开始。

## F1. 构建 API 地址确认（重要）

构建前先确认 `src/environments/environment.prod.ts` 中的 `apiURL` 指向后端实际地址（Angular 的 API 地址是**构建时打进产物**的，改了必须重新 build）：

```bash
cat ~/bean-engine-fe/src/environments/environment.prod.ts
```

> 当前该文件是 `production: false`、apiURL 指向 `http://searchgank.com:3000`，注意改为生产环境的真实后端地址后再构建。

## F2. 拉取代码

```bash
git clone -b main <前端仓库地址> ~/bean-engine-fe
# 已 clone 过则: cd ~/bean-engine-fe && git pull
```

## F3. 安装依赖并构建

```bash
cd ~/bean-engine-fe
yarn config set registry https://registry.npmmirror.com
yarn install --frozen-lockfile
yarn build
```

产物位置：`~/bean-engine-fe/dist/bean-engine-fe/`（Angular 17 新构建器会多一层 `browser/` 子目录，以实际生成为准）。

## F4. 安装并配置 Nginx

```bash
sudo apt install -y nginx
sudo vim /etc/nginx/sites-available/bean-fe
```

配置内容（`server_name` 换成你的域名或 IP）：

```nginx
server {
    listen 80;
    server_name searchgank.com;   # 改成实际域名/IP

    root /home/ecs-user/bean-engine-fe/dist/bean-engine-fe/browser;
    index index.html;

    # Angular SPA 路由回退
    location / {
        try_files $uri $uri/ /index.html;
    }

    # 静态资源缓存
    location ~* \.(js|css|png|jpg|jpeg|gif|svg|ico|woff2?)$ {
        expires 7d;
        add_header Cache-Control "public";
    }

    # 反向代理后端 API（前端也可直接走 http://IP:3000，二选一）
    # location /api/ {
    #     proxy_pass http://127.0.0.1:3000/;
    #     proxy_set_header Host $host;
    #     proxy_set_header X-Real-IP $remote_addr;
    # }
}
```

启用站点：

```bash
sudo ln -sf /etc/nginx/sites-available/bean-fe /etc/nginx/sites-enabled/bean-fe
sudo rm -f /etc/nginx/sites-enabled/default   # 移除默认站点(可选)
sudo nginx -t                                 # 校验配置
sudo systemctl reload nginx
```

## F5. 验证

```bash
curl -I http://localhost/        # 应返回 200 且 Content-Type: text/html
```

浏览器访问 `http://<域名或IP>/` 确认页面正常、能调通后端接口。

## 前端后续更新

```bash
cd ~/bean-engine-fe && git pull && yarn install && yarn build
# 构建完成即生效，无需重启 Nginx；若 nginx 报权限问题见下方注意
```

## 常见问题

- **403 Forbidden**：Nginx worker 用户读不了 home 目录，执行 `chmod 755 /home/ecs-user`（或把构建产物同步到 `/var/www` 下）。
- **页面能打开但接口报错**：检查 `environment.prod.ts` 的 `apiURL`，以及后端 `pm2 status` 是否在跑。
- **刷新 404**：`try_files ... /index.html` 配置缺失。
- **HTTPS**：域名已解析到本机时可执行 `sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx` 一键配证书。
