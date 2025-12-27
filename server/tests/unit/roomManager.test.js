const RoomManager = require('../../roomManager');

describe('RoomManager', () => {
  let roomManager;

  beforeEach(() => {
    roomManager = new RoomManager();
  });

  describe('generateRoomId', () => {
    it('should generate a valid UUID', () => {
      const roomId = roomManager.generateRoomId();
      expect(roomId).toBeDefined();
      expect(typeof roomId).toBe('string');
      expect(roomId.length).toBeGreaterThan(0);
    });
  });

  describe('createRoom', () => {
    it('should create a new room with provided ID', () => {
      const room = roomManager.createRoom('test-room');
      expect(room.id).toBe('test-room');
      expect(room.participants.size).toBe(0);
      expect(room.chatHistory).toEqual([]);
    });

    it('should generate ID if not provided', () => {
      const room = roomManager.createRoom();
      expect(room.id).toBeDefined();
      expect(room.id.length).toBeGreaterThan(0);
    });

    it('should return existing room if ID already exists', () => {
      const room1 = roomManager.createRoom('test-room');
      const room2 = roomManager.createRoom('test-room');
      expect(room1).toBe(room2);
    });
  });

  describe('joinRoom', () => {
    it('should add participant to room', () => {
      const { room, participant } = roomManager.joinRoom('room1', 'User1', 'socket1');
      
      expect(room.id).toBe('room1');
      expect(participant.name).toBe('User1');
      expect(participant.socketId).toBe('socket1');
      expect(room.participants.size).toBe(1);
    });

    it('should allow multiple participants in same room', () => {
      roomManager.joinRoom('room1', 'User1', 'socket1');
      roomManager.joinRoom('room1', 'User2', 'socket2');
      
      const participants = roomManager.getParticipants('room1');
      expect(participants.length).toBe(2);
    });
  });

  describe('leaveRoom', () => {
    it('should remove participant from room', () => {
      roomManager.joinRoom('room1', 'User1', 'socket1');
      const result = roomManager.leaveRoom('socket1');
      
      expect(result).not.toBeNull();
      expect(result.roomId).toBe('room1');
      expect(roomManager.getParticipants('room1').length).toBe(0);
    });

    it('should return null for unknown socket', () => {
      const result = roomManager.leaveRoom('unknown-socket');
      expect(result).toBeNull();
    });

    it('should delete empty room', () => {
      roomManager.joinRoom('room1', 'User1', 'socket1');
      roomManager.leaveRoom('socket1');
      
      expect(roomManager.getRoom('room1')).toBeNull();
    });
  });

  describe('addChatMessage', () => {
    it('should add message to room chat history', () => {
      roomManager.createRoom('room1');
      const message = roomManager.addChatMessage('room1', 'user1', 'User1', 'Hello');
      
      expect(message).not.toBeNull();
      expect(message.content).toBe('Hello');
      expect(message.senderName).toBe('User1');
      expect(message.timestamp).toBeDefined();
    });

    it('should reject empty messages', () => {
      roomManager.createRoom('room1');
      const message = roomManager.addChatMessage('room1', 'user1', 'User1', '');
      expect(message).toBeNull();
    });

    it('should reject whitespace-only messages', () => {
      roomManager.createRoom('room1');
      const message = roomManager.addChatMessage('room1', 'user1', 'User1', '   ');
      expect(message).toBeNull();
    });
  });

  describe('getChatHistory', () => {
    it('should return all messages in order', () => {
      roomManager.createRoom('room1');
      roomManager.addChatMessage('room1', 'user1', 'User1', 'First');
      roomManager.addChatMessage('room1', 'user2', 'User2', 'Second');
      
      const history = roomManager.getChatHistory('room1');
      expect(history.length).toBe(2);
      expect(history[0].content).toBe('First');
      expect(history[1].content).toBe('Second');
    });
  });
});
