const { v4: uuidv4 } = require('uuid');

// 房间空置后自动删除的延迟时间（毫秒）
const ROOM_CLEANUP_DELAY = 10 * 60 * 1000; // 10 分钟

/**
 * Room Manager - Manages video chat rooms, participants, and chat history
 * 
 * @typedef {Object} Participant
 * @property {string} id - Unique participant ID
 * @property {string} name - Display name
 * @property {string} socketId - Socket.IO socket ID
 * 
 * @typedef {Object} ChatMessage
 * @property {string} id - Unique message ID
 * @property {string} senderId - Sender's participant ID
 * @property {string} senderName - Sender's display name
 * @property {string} content - Message content
 * @property {number} timestamp - Unix timestamp
 * 
 * @typedef {Object} Room
 * @property {string} id - Unique room ID
 * @property {Map<string, Participant>} participants - Map of participant ID to Participant
 * @property {ChatMessage[]} chatHistory - Array of chat messages
 * @property {number} createdAt - Room creation timestamp
 * @property {number|null} emptyAt - Timestamp when room became empty (null if not empty)
 * @property {NodeJS.Timeout|null} cleanupTimer - Timer for delayed cleanup
 * @property {string|null} screenSharerId - ID of participant currently sharing screen (null if none)
 */

class RoomManager {
  constructor() {
    /** @type {Map<string, Room>} */
    this.rooms = new Map();
    /** @type {Map<string, string>} */
    this.socketToRoom = new Map(); // Maps socketId to roomId
    /** @type {Map<string, string>} */
    this.socketToParticipant = new Map(); // Maps socketId to participantId
  }

  /**
   * Generate a unique room ID
   * @returns {string} Unique room ID
   */
  generateRoomId() {
    return uuidv4();
  }

  /**
   * Create a new room or get existing room
   * @param {string} roomId - Room ID (optional, will generate if not provided)
   * @returns {Room} The created or existing room
   */
  createRoom(roomId = null) {
    const id = roomId || this.generateRoomId();
    
    if (!this.rooms.has(id)) {
      this.rooms.set(id, {
        id,
        participants: new Map(),
        chatHistory: [],
        createdAt: Date.now(),
        emptyAt: Date.now(), // 新创建的房间是空的
        cleanupTimer: null,
        screenSharerId: null // 当前共享屏幕的用户 ID
      });
    }
    
    return this.rooms.get(id);
  }

  /**
   * Get a room by ID
   * @param {string} roomId - Room ID
   * @returns {Room|null} The room or null if not found
   */
  getRoom(roomId) {
    return this.rooms.get(roomId) || null;
  }

  /**
   * Join a room
   * @param {string} roomId - Room ID to join
   * @param {string} userName - User's display name
   * @param {string} socketId - Socket.IO socket ID
   * @returns {{room: Room, participant: Participant, isNewRoom: boolean}} Join result
   */
  joinRoom(roomId, userName, socketId) {
    const isNewRoom = !this.rooms.has(roomId);
    const room = this.createRoom(roomId);
    
    // 取消延迟删除定时器（如果有的话）
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    
    // 房间不再为空
    room.emptyAt = null;
    
    const participantId = uuidv4();
    const participant = {
      id: participantId,
      name: userName,
      socketId
    };
    
    room.participants.set(participantId, participant);
    this.socketToRoom.set(socketId, roomId);
    this.socketToParticipant.set(socketId, participantId);
    
    return { room, participant, isNewRoom };
  }

  /**
   * Leave a room
   * @param {string} socketId - Socket.IO socket ID
   * @returns {{roomId: string, participantId: string, participant: Participant, remainingParticipants: number, wasScreenSharing: boolean}|null} Leave result or null
   */
  leaveRoom(socketId) {
    const roomId = this.socketToRoom.get(socketId);
    const participantId = this.socketToParticipant.get(socketId);
    
    if (!roomId || !participantId) {
      return null;
    }
    
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    
    const participant = room.participants.get(participantId);
    
    // 检查离开的用户是否正在共享屏幕
    const wasScreenSharing = room.screenSharerId === participantId;
    if (wasScreenSharing) {
      room.screenSharerId = null;
    }
    
    room.participants.delete(participantId);
    this.socketToRoom.delete(socketId);
    this.socketToParticipant.delete(socketId);
    
    const remainingParticipants = room.participants.size;
    
    // 如果房间为空，设置延迟删除定时器
    if (remainingParticipants === 0) {
      room.emptyAt = Date.now();
      this._scheduleRoomCleanup(roomId);
    }
    
    return { roomId, participantId, participant, remainingParticipants, wasScreenSharing };
  }

  /**
   * Schedule room cleanup after delay
   * @param {string} roomId - Room ID to cleanup
   * @private
   */
  _scheduleRoomCleanup(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    
    // 清除之前的定时器（如果有）
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
    }
    
    // 设置新的延迟删除定时器
    room.cleanupTimer = setTimeout(() => {
      const currentRoom = this.rooms.get(roomId);
      // 只有当房间仍然为空时才删除
      if (currentRoom && currentRoom.participants.size === 0) {
        this.rooms.delete(roomId);
        console.log(`Room ${roomId} deleted after ${ROOM_CLEANUP_DELAY / 1000 / 60} minutes of inactivity`);
      }
    }, ROOM_CLEANUP_DELAY);
  }

  /**
   * Get all participants in a room
   * @param {string} roomId - Room ID
   * @returns {Participant[]} Array of participants
   */
  getParticipants(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return [];
    }
    return Array.from(room.participants.values());
  }

  /**
   * Get participant by socket ID
   * @param {string} socketId - Socket.IO socket ID
   * @returns {Participant|null} Participant or null
   */
  getParticipantBySocketId(socketId) {
    const roomId = this.socketToRoom.get(socketId);
    const participantId = this.socketToParticipant.get(socketId);
    
    if (!roomId || !participantId) {
      return null;
    }
    
    const room = this.rooms.get(roomId);
    return room ? room.participants.get(participantId) : null;
  }

  /**
   * Get room ID by socket ID
   * @param {string} socketId - Socket.IO socket ID
   * @returns {string|null} Room ID or null
   */
  getRoomIdBySocketId(socketId) {
    return this.socketToRoom.get(socketId) || null;
  }

  /**
   * Add a chat message to a room
   * @param {string} roomId - Room ID
   * @param {string} senderId - Sender's participant ID
   * @param {string} senderName - Sender's display name
   * @param {string} content - Message content
   * @returns {ChatMessage|null} The created message or null if room not found
   */
  addChatMessage(roomId, senderId, senderName, content) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    
    // Reject empty or whitespace-only messages
    if (!content || content.trim().length === 0) {
      return null;
    }
    
    const message = {
      id: uuidv4(),
      senderId,
      senderName,
      content: content.trim(),
      timestamp: Date.now()
    };
    
    room.chatHistory.push(message);
    return message;
  }

  /**
   * Get chat history for a room
   * @param {string} roomId - Room ID
   * @returns {ChatMessage[]} Array of chat messages
   */
  getChatHistory(roomId) {
    const room = this.rooms.get(roomId);
    return room ? [...room.chatHistory] : [];
  }

  /**
   * Get socket ID for a participant
   * @param {string} roomId - Room ID
   * @param {string} participantId - Participant ID
   * @returns {string|null} Socket ID or null
   */
  getSocketIdForParticipant(roomId, participantId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    
    const participant = room.participants.get(participantId);
    return participant ? participant.socketId : null;
  }

  /**
   * Get room info for client
   * @param {string} roomId - Room ID
   * @returns {{id: string, participants: Participant[], chatHistory: ChatMessage[], screenSharerId: string|null}|null} Room info or null
   */
  getRoomInfo(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    
    return {
      id: room.id,
      participants: Array.from(room.participants.values()),
      chatHistory: [...room.chatHistory],
      screenSharerId: room.screenSharerId
    };
  }

  /**
   * Start screen sharing for a participant
   * @param {string} roomId - Room ID
   * @param {string} participantId - Participant ID
   * @returns {{success: boolean, error?: string, currentSharerId?: string}} Result
   */
  startScreenShare(roomId, participantId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { success: false, error: 'Room not found' };
    }
    
    // 检查是否已有人在共享
    if (room.screenSharerId && room.screenSharerId !== participantId) {
      const currentSharer = room.participants.get(room.screenSharerId);
      return { 
        success: false, 
        error: 'Another user is already sharing',
        currentSharerId: room.screenSharerId,
        currentSharerName: currentSharer ? currentSharer.name : 'Unknown'
      };
    }
    
    room.screenSharerId = participantId;
    return { success: true };
  }

  /**
   * Stop screen sharing for a participant
   * @param {string} roomId - Room ID
   * @param {string} participantId - Participant ID
   * @returns {{success: boolean, error?: string}} Result
   */
  stopScreenShare(roomId, participantId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { success: false, error: 'Room not found' };
    }
    
    // 只有当前共享者才能停止共享
    if (room.screenSharerId === participantId) {
      room.screenSharerId = null;
      return { success: true };
    }
    
    return { success: false, error: 'Not the current sharer' };
  }

  /**
   * Get current screen sharer in a room
   * @param {string} roomId - Room ID
   * @returns {string|null} Participant ID of current sharer or null
   */
  getScreenSharer(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.screenSharerId : null;
  }

  /**
   * Get all rooms summary for listing
   * @returns {Array<{id: string, participantCount: number, createdAt: number, isEmpty: boolean}>}
   */
  getAllRooms() {
    const roomsList = [];
    
    for (const [id, room] of this.rooms) {
      roomsList.push({
        id,
        participantCount: room.participants.size,
        createdAt: room.createdAt,
        isEmpty: room.participants.size === 0,
        emptyAt: room.emptyAt
      });
    }
    
    // 按创建时间倒序排列（最新的在前）
    roomsList.sort((a, b) => b.createdAt - a.createdAt);
    
    return roomsList;
  }
}

module.exports = RoomManager;
