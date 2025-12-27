# Design Document: Video Chat Room

## Overview

本设计文档描述了一个基于 WebRTC 的网页视频聊天室应用。系统采用点对点架构进行媒体传输，使用 Socket.IO 作为信令服务器协调连接建立。

### 技术选型

- **前端**: 原生 HTML5 + CSS3 + JavaScript (无框架依赖，轻量化)
- **后端**: Node.js + Express + Socket.IO
- **实时通信**: WebRTC (RTCPeerConnection, MediaStream API)
- **文字聊天**: WebRTC DataChannel (点对点) + Socket.IO (广播)

## Architecture

```mermaid
graph TB
    subgraph "Browser A"
        UA[User Interface]
        WA[WebRTC Manager]
        SA[Socket Client]
    end
    
    subgraph "Browser B"
        UB[User Interface]
        WB[WebRTC Manager]
        SB[Socket Client]
    end
    
    subgraph "Server"
        SS[Signaling Server]
        RM[Room Manager]
    end
    
    UA --> WA
    WA --> SA
    SA <--> SS
    SS <--> SB
    SB --> WB
    WB --> UB
    
    WA <-.->|P2P Media/Data| WB
    
    SS --> RM
```

### 连接流程

```mermaid
sequenceDiagram
    participant A as User A
    participant S as Signaling Server
    participant B as User B
    
    A->>S: join-room(roomId)
    S->>A: room-joined(participants)
    S->>B: user-joined(userId)
    
    A->>A: createOffer()
    A->>S: offer(to: B, sdp)
    S->>B: offer(from: A, sdp)
    
    B->>B: createAnswer()
    B->>S: answer(to: A, sdp)
    S->>A: answer(from: B, sdp)
    
    A->>S: ice-candidate(to: B)
    S->>B: ice-candidate(from: A)
    B->>S: ice-candidate(to: A)
    S->>A: ice-candidate(from: B)
    
    A<-->B: P2P Connection Established
```

## Components and Interfaces

### 1. SignalingServer (Node.js)

负责房间管理和 WebRTC 信令转发。

```typescript
interface Room {
  id: string;
  participants: Map<string, Participant>;
  chatHistory: ChatMessage[];
}

interface Participant {
  id: string;
  name: string;
  socketId: string;
}

interface SignalingEvents {
  // Client -> Server
  'join-room': (roomId: string, userName: string) => void;
  'leave-room': () => void;
  'offer': (targetId: string, sdp: RTCSessionDescriptionInit) => void;
  'answer': (targetId: string, sdp: RTCSessionDescriptionInit) => void;
  'ice-candidate': (targetId: string, candidate: RTCIceCandidateInit) => void;
  'chat-message': (message: string) => void;
  
  // Server -> Client
  'room-joined': (roomInfo: RoomInfo) => void;
  'user-joined': (participant: Participant) => void;
  'user-left': (userId: string) => void;
  'offer-received': (fromId: string, sdp: RTCSessionDescriptionInit) => void;
  'answer-received': (fromId: string, sdp: RTCSessionDescriptionInit) => void;
  'ice-candidate-received': (fromId: string, candidate: RTCIceCandidateInit) => void;
  'chat-message-received': (message: ChatMessage) => void;
}
```

### 2. WebRTCManager (Client)

管理所有 WebRTC 连接和媒体流。

```typescript
interface WebRTCManager {
  localStream: MediaStream | null;
  screenStream: MediaStream | null;
  peerConnections: Map<string, RTCPeerConnection>;
  
  // 媒体控制
  initLocalStream(): Promise<MediaStream>;
  startScreenShare(): Promise<MediaStream>;
  stopScreenShare(): void;
  toggleAudio(enabled: boolean): void;
  toggleVideo(enabled: boolean): void;
  
  // 连接管理
  createPeerConnection(peerId: string): RTCPeerConnection;
  createOffer(peerId: string): Promise<RTCSessionDescriptionInit>;
  handleOffer(peerId: string, sdp: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit>;
  handleAnswer(peerId: string, sdp: RTCSessionDescriptionInit): Promise<void>;
  addIceCandidate(peerId: string, candidate: RTCIceCandidateInit): Promise<void>;
  closePeerConnection(peerId: string): void;
  
  // 事件回调
  onRemoteStream: (peerId: string, stream: MediaStream) => void;
  onConnectionStateChange: (peerId: string, state: RTCPeerConnectionState) => void;
}
```

### 3. ChatManager (Client)

管理文字聊天功能。

```typescript
interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  content: string;
  timestamp: number;
}

interface ChatManager {
  messages: ChatMessage[];
  
  sendMessage(content: string): void;
  receiveMessage(message: ChatMessage): void;
  getHistory(): ChatMessage[];
  
  onMessageReceived: (message: ChatMessage) => void;
}
```

### 4. UIController (Client)

管理用户界面交互。

```typescript
interface UIController {
  // 视频网格管理
  addVideoElement(userId: string, stream: MediaStream, isLocal: boolean): void;
  removeVideoElement(userId: string): void;
  updateVideoGrid(): void;
  
  // 控制按钮状态
  updateMuteButton(isMuted: boolean): void;
  updateVideoButton(isVideoOff: boolean): void;
  updateScreenShareButton(isSharing: boolean): void;
  
  // 聊天面板
  addChatMessage(message: ChatMessage): void;
  toggleChatPanel(): void;
  
  // 通知和状态
  showNotification(message: string, type: 'info' | 'error' | 'success'): void;
  updateConnectionStatus(status: string): void;
  showParticipantList(participants: Participant[]): void;
}
```

## Data Models

### Room State

```typescript
interface RoomState {
  roomId: string;
  localUser: {
    id: string;
    name: string;
    isAudioEnabled: boolean;
    isVideoEnabled: boolean;
    isScreenSharing: boolean;
  };
  participants: Participant[];
  chatMessages: ChatMessage[];
  connectionStatus: 'connecting' | 'connected' | 'disconnected' | 'reconnecting';
}
```

### Media Constraints

```typescript
const defaultMediaConstraints: MediaStreamConstraints = {
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30 }
  },
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true
  }
};

const screenShareConstraints: DisplayMediaStreamOptions = {
  video: {
    cursor: 'always',
    displaySurface: 'monitor'
  },
  audio: false
};
```

### RTCPeerConnection Configuration

```typescript
const rtcConfig: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ],
  iceCandidatePoolSize: 10
};
```



## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Room ID Uniqueness

*For any* number of room IDs generated by the system, all IDs should be unique (no duplicates).

**Validates: Requirements 1.4**

### Property 2: Participant List Consistency

*For any* room state, the displayed participant list should exactly match the set of users who have joined and not yet left the room.

**Validates: Requirements 1.2, 1.3, 6.2**

### Property 3: Media Toggle State Inversion

*For any* media state (audio or video), toggling it should invert the enabled state (true becomes false, false becomes true).

**Validates: Requirements 2.4, 2.5**

### Property 4: Screen Share State Indicator

*For any* user who is screen sharing, all other participants in the room should see a visual indicator showing that user is sharing their screen.

**Validates: Requirements 3.3**

### Property 5: Screen Share Stop Restores Original Stream

*For any* user who stops screen sharing, their video stream should be restored to the original camera stream.

**Validates: Requirements 3.4**

### Property 6: Empty Message Rejection

*For any* string composed entirely of whitespace characters (including empty string), attempting to send it as a chat message should be rejected and the message list should remain unchanged.

**Validates: Requirements 4.3**

### Property 7: Chat Message Format Completeness

*For any* received chat message, the displayed format should contain the sender's name and a valid timestamp.

**Validates: Requirements 4.2**

### Property 8: Chat History Persistence

*For any* sequence of messages sent during a session, all messages should be retrievable from the chat history in the order they were sent.

**Validates: Requirements 4.4**

### Property 9: Chat History Synchronization

*For any* new participant joining a room with existing chat history, they should receive all messages that were sent before they joined.

**Validates: Requirements 4.5**

### Property 10: Connection Status Accuracy

*For any* signaling server connection state change, the UI should reflect the current connection status accurately.

**Validates: Requirements 6.3**

### Property 11: Reconnection Attempt on Failure

*For any* WebRTC connection failure, the system should initiate at least one reconnection attempt before giving up.

**Validates: Requirements 6.1**

## Error Handling

### Media Permission Errors

| Error Type | Handling Strategy |
|------------|-------------------|
| Camera access denied | Display error message, allow text-only participation |
| Microphone access denied | Display error message, allow video-only or text-only participation |
| Screen share denied | Display error message, continue with normal video |
| Device not found | Display error message with troubleshooting tips |

### Connection Errors

| Error Type | Handling Strategy |
|------------|-------------------|
| Signaling server disconnect | Show status indicator, attempt reconnection with exponential backoff |
| WebRTC connection failure | Attempt ICE restart, then full reconnection |
| ICE gathering failure | Try alternative STUN servers, notify user if all fail |
| Peer connection timeout | Remove peer from UI, notify user |

### Reconnection Strategy

```typescript
const reconnectionConfig = {
  maxAttempts: 5,
  initialDelay: 1000,  // 1 second
  maxDelay: 30000,     // 30 seconds
  backoffMultiplier: 2
};

function calculateDelay(attempt: number): number {
  const delay = reconnectionConfig.initialDelay * 
    Math.pow(reconnectionConfig.backoffMultiplier, attempt);
  return Math.min(delay, reconnectionConfig.maxDelay);
}
```

## Testing Strategy

### Unit Tests

单元测试用于验证具体示例和边界情况：

1. **Room Manager Tests**
   - 创建新房间
   - 加入已存在的房间
   - 用户离开房间
   - 房间 ID 格式验证

2. **Chat Manager Tests**
   - 发送有效消息
   - 拒绝空消息
   - 消息格式化（包含发送者和时间戳）
   - 历史记录检索

3. **Media Control Tests**
   - 音频静音切换
   - 视频开关切换
   - 屏幕共享状态管理

4. **Connection Manager Tests**
   - 连接状态转换
   - 重连延迟计算
   - ICE candidate 处理

### Property-Based Tests

属性测试用于验证跨所有输入的通用属性：

- **测试框架**: fast-check (JavaScript/TypeScript)
- **最小迭代次数**: 100 次
- **标签格式**: `Feature: video-chat-room, Property N: [property description]`

每个正确性属性将实现为单独的属性测试：

1. Property 1: 生成多个房间 ID，验证无重复
2. Property 2: 模拟用户加入/离开，验证参与者列表一致性
3. Property 3: 随机初始状态，验证切换后状态反转
4. Property 6: 生成各种空白字符串，验证全部被拒绝
5. Property 7: 生成随机消息，验证格式包含必要字段
6. Property 8: 发送随机消息序列，验证历史记录完整性
7. Property 9: 模拟新用户加入，验证收到完整历史

### Integration Tests

集成测试验证组件间交互：

1. 完整的加入房间流程
2. 多用户聊天消息广播
3. 屏幕共享开始/停止流程
4. 断线重连流程

## File Structure

```
video-chat-room/
├── server/
│   ├── index.js           # Express + Socket.IO 服务器入口
│   ├── roomManager.js     # 房间管理逻辑
│   └── package.json
├── client/
│   ├── index.html         # 主页面
│   ├── css/
│   │   └── styles.css     # 样式文件
│   └── js/
│       ├── main.js        # 应用入口
│       ├── webrtc.js      # WebRTC 管理
│       ├── chat.js        # 聊天功能
│       ├── ui.js          # UI 控制
│       └── socket.js      # Socket.IO 客户端
└── tests/
    ├── unit/
    │   ├── roomManager.test.js
    │   ├── chat.test.js
    │   └── mediaControl.test.js
    └── property/
        ├── roomId.property.test.js
        ├── chat.property.test.js
        └── mediaToggle.property.test.js
```
