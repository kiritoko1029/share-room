# Video Chat Room

基于 WebRTC 的网页视频聊天室应用，支持多用户实时视频通话、屏幕共享和文字消息聊天功能。

## 功能

- 多人房间：输入房间 ID 加入；留空自动创建新房间
- 音视频控制：麦克风/摄像头开关
- 屏幕共享：分辨率、帧率、系统音频、视频码率上限（设置会持久化）
- 聊天：房间内文字消息

## 环境要求

- Node.js >= 18（服务端）
- 推荐 Chrome/Edge/Firefox 新版本
- 屏幕共享依赖浏览器安全策略：仅在 `https://` 或 `http://localhost`/`http://127.0.0.1` 下可用

## 项目结构

```
./
├── server/           # 信令服务器
│   ├── index.js      # Express + Socket.IO 服务器入口
│   ├── roomManager.js # 房间管理逻辑
│   └── tests/        # 服务器测试
├── client/           # 客户端应用
│   ├── index.html    # 主页面
│   ├── css/          # 样式文件
│   ├── js/           # JavaScript 模块
│   └── tests/        # 客户端测试
└── README.md
```

## 快速开始

### 安装依赖

运行服务只需要安装 `server/` 依赖；`client/` 下的依赖主要用于测试/校验（运行时由服务端直接静态托管 `client/`）。

```bash
# 安装服务器依赖
cd server
npm install

# （可选）安装客户端依赖：用于运行 client 测试/lint
# cd ../client
# npm install
```

### 运行服务器

```bash
cd server
npm start
```

打开 `http://localhost:3000`。

> 局域网访问：其他设备可用 `http://<服务器IP>:3000` 打开。
> 但注意：在 `http://<IP>` 下浏览器通常会禁用屏幕共享（需 HTTPS 或 localhost）。

### 本地开发

```bash
cd server
npm run dev
```

### 运行测试

```bash
# 服务器测试
cd server
npm test

# 客户端测试
cd client
npm test
```

## 部署（HTTPS/公网）

如果需要在公网或局域网 IP 下使用屏幕共享，建议通过反向代理提供 HTTPS（同时支持 WebSocket）。示例（Caddy）：

```caddyfile
your.domain.com {
  reverse_proxy localhost:3000
}
```

也可以使用 Nginx/Traefik/Cloudflare Tunnel 等方式终止 TLS，然后转发到 `3000` 端口。

## 配置

- `PORT`：服务端监听端口（默认 `3000`）

## 技术栈

- **前端**: HTML5 + CSS3 + JavaScript
- **后端**: Node.js + Express + Socket.IO
- **实时通信**: WebRTC
- **测试**: Jest + fast-check (属性测试)
