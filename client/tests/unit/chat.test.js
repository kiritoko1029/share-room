/**
 * Unit tests for Chat Manager module
 */

const { ChatManager, isValidMessageContent, formatTimestamp } = require('../../js/chat.js');

describe('ChatManager', () => {
  let chatManager;

  beforeEach(() => {
    chatManager = new ChatManager();
    chatManager.setLocalUser('user1', 'Test User');
  });

  describe('setLocalUser', () => {
    it('should set local user information', () => {
      chatManager.setLocalUser('user123', 'John Doe');
      expect(chatManager.localUserId).toBe('user123');
      expect(chatManager.localUserName).toBe('John Doe');
    });
  });

  describe('sendMessage', () => {
    it('should create and store a valid message', () => {
      const message = chatManager.sendMessage('Hello, world!');
      
      expect(message).not.toBeNull();
      expect(message.content).toBe('Hello, world!');
      expect(message.senderId).toBe('user1');
      expect(message.senderName).toBe('Test User');
      expect(message.timestamp).toBeDefined();
      expect(message.id).toBeDefined();
    });

    it('should reject empty messages', () => {
      const message = chatManager.sendMessage('');
      expect(message).toBeNull();
      expect(chatManager.getMessageCount()).toBe(0);
    });

    it('should reject whitespace-only messages', () => {
      const message = chatManager.sendMessage('   ');
      expect(message).toBeNull();
      expect(chatManager.getMessageCount()).toBe(0);
    });

    it('should trim message content', () => {
      const message = chatManager.sendMessage('  Hello  ');
      expect(message.content).toBe('Hello');
    });

    it('should trigger onMessageReceived callback', () => {
      const callback = jest.fn();
      chatManager.onMessageReceived = callback;
      
      chatManager.sendMessage('Test message');
      
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it('should trigger onSendMessage callback', () => {
      const callback = jest.fn();
      chatManager.onSendMessage = callback;
      
      chatManager.sendMessage('Test message');
      
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('receiveMessage', () => {
    it('should store received messages', () => {
      const message = {
        id: 'msg_123',
        senderId: 'user2',
        senderName: 'Other User',
        content: 'Hello!',
        timestamp: Date.now()
      };

      chatManager.receiveMessage(message);
      
      expect(chatManager.getMessageCount()).toBe(1);
      expect(chatManager.getHistory()[0].content).toBe('Hello!');
    });

    it('should not store duplicate messages', () => {
      const message = {
        id: 'msg_123',
        senderId: 'user2',
        senderName: 'Other User',
        content: 'Hello!',
        timestamp: Date.now()
      };

      chatManager.receiveMessage(message);
      chatManager.receiveMessage(message);
      
      expect(chatManager.getMessageCount()).toBe(1);
    });

    it('should trigger onMessageReceived callback', () => {
      const callback = jest.fn();
      chatManager.onMessageReceived = callback;
      
      chatManager.receiveMessage({
        id: 'msg_123',
        senderId: 'user2',
        senderName: 'Other User',
        content: 'Hello!',
        timestamp: Date.now()
      });
      
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('loadHistory', () => {
    it('should load chat history', () => {
      const history = [
        { id: 'msg_1', senderId: 'user2', senderName: 'User 2', content: 'First', timestamp: 1000 },
        { id: 'msg_2', senderId: 'user3', senderName: 'User 3', content: 'Second', timestamp: 2000 }
      ];

      chatManager.loadHistory(history);
      
      expect(chatManager.getMessageCount()).toBe(2);
    });

    it('should sort history by timestamp', () => {
      const history = [
        { id: 'msg_2', senderId: 'user2', senderName: 'User 2', content: 'Second', timestamp: 2000 },
        { id: 'msg_1', senderId: 'user3', senderName: 'User 3', content: 'First', timestamp: 1000 }
      ];

      chatManager.loadHistory(history);
      const messages = chatManager.getHistory();
      
      expect(messages[0].content).toBe('First');
      expect(messages[1].content).toBe('Second');
    });

    it('should clear existing messages when loading history', () => {
      chatManager.sendMessage('Existing message');
      
      chatManager.loadHistory([
        { id: 'msg_1', senderId: 'user2', senderName: 'User 2', content: 'New', timestamp: 1000 }
      ]);
      
      expect(chatManager.getMessageCount()).toBe(1);
      expect(chatManager.getHistory()[0].content).toBe('New');
    });
  });

  describe('getHistory', () => {
    it('should return a copy of messages array', () => {
      chatManager.sendMessage('Test');
      const history = chatManager.getHistory();
      
      history.push({ id: 'fake' });
      
      expect(chatManager.getMessageCount()).toBe(1);
    });
  });

  describe('formatMessage', () => {
    it('should add formatted time and isLocal flag', () => {
      const message = chatManager.sendMessage('Test');
      const formatted = chatManager.formatMessage(message);
      
      expect(formatted.formattedTime).toBeDefined();
      expect(formatted.isLocal).toBe(true);
    });

    it('should mark remote messages as not local', () => {
      const message = {
        id: 'msg_123',
        senderId: 'other_user',
        senderName: 'Other',
        content: 'Hello',
        timestamp: Date.now()
      };
      
      const formatted = chatManager.formatMessage(message);
      expect(formatted.isLocal).toBe(false);
    });
  });

  describe('clear', () => {
    it('should remove all messages', () => {
      chatManager.sendMessage('Test 1');
      chatManager.sendMessage('Test 2');
      
      chatManager.clear();
      
      expect(chatManager.getMessageCount()).toBe(0);
    });
  });
});

describe('isValidMessageContent', () => {
  it('should return true for valid content', () => {
    expect(isValidMessageContent('Hello')).toBe(true);
    expect(isValidMessageContent('  Hello  ')).toBe(true);
    expect(isValidMessageContent('a')).toBe(true);
  });

  it('should return false for empty string', () => {
    expect(isValidMessageContent('')).toBe(false);
  });

  it('should return false for whitespace-only strings', () => {
    expect(isValidMessageContent('   ')).toBe(false);
    expect(isValidMessageContent('\t')).toBe(false);
    expect(isValidMessageContent('\n')).toBe(false);
    expect(isValidMessageContent('  \t\n  ')).toBe(false);
  });

  it('should return false for non-string values', () => {
    expect(isValidMessageContent(null)).toBe(false);
    expect(isValidMessageContent(undefined)).toBe(false);
    expect(isValidMessageContent(123)).toBe(false);
  });
});

describe('formatTimestamp', () => {
  it('should format timestamp as HH:MM', () => {
    // Create a specific date: Jan 1, 2024, 14:30
    const date = new Date(2024, 0, 1, 14, 30, 0);
    const result = formatTimestamp(date.getTime());
    
    expect(result).toBe('14:30');
  });

  it('should pad single digit hours and minutes', () => {
    // Create a specific date: Jan 1, 2024, 09:05
    const date = new Date(2024, 0, 1, 9, 5, 0);
    const result = formatTimestamp(date.getTime());
    
    expect(result).toBe('09:05');
  });
});
