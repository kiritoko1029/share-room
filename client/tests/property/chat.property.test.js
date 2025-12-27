/**
 * Property-Based Tests for Chat Manager
 * Feature: video-chat-room
 */

const fc = require('fast-check');
const { ChatManager, isValidMessageContent, formatTimestamp } = require('../../js/chat.js');

/**
 * Property 6: Empty Message Rejection
 * For any string composed entirely of whitespace characters (including empty string),
 * attempting to send it as a chat message should be rejected and the message list should remain unchanged.
 * Validates: Requirements 4.3
 */
describe('Property 6: Empty Message Rejection', () => {
  it('should reject any whitespace-only string and leave message list unchanged', () => {
    fc.assert(
      fc.property(
        // Generate strings composed entirely of whitespace characters
        fc.stringOf(fc.constantFrom(' ', '\t', '\n', '\r', '\f', '\v')),
        (whitespaceString) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('user1', 'Test User');
          
          const initialCount = chatManager.getMessageCount();
          const result = chatManager.sendMessage(whitespaceString);
          const finalCount = chatManager.getMessageCount();
          
          // Property: whitespace-only messages should be rejected (return null)
          // and message count should remain unchanged
          return result === null && finalCount === initialCount;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should reject empty string and leave message list unchanged', () => {
    const chatManager = new ChatManager();
    chatManager.setLocalUser('user1', 'Test User');
    
    const initialCount = chatManager.getMessageCount();
    const result = chatManager.sendMessage('');
    const finalCount = chatManager.getMessageCount();
    
    expect(result).toBeNull();
    expect(finalCount).toBe(initialCount);
  });

  it('should validate isValidMessageContent returns false for any whitespace-only string', () => {
    fc.assert(
      fc.property(
        fc.stringOf(fc.constantFrom(' ', '\t', '\n', '\r', '\f', '\v')),
        (whitespaceString) => {
          return isValidMessageContent(whitespaceString) === false;
        }
      ),
      { numRuns: 100 }
    );
  });
});


/**
 * Property 7: Chat Message Format Completeness
 * For any received chat message, the displayed format should contain
 * the sender's name and a valid timestamp.
 * Validates: Requirements 4.2
 */
describe('Property 7: Chat Message Format Completeness', () => {
  it('should format any message with sender name and valid timestamp', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }), // senderId
        fc.string({ minLength: 1 }), // senderName
        fc.string({ minLength: 1 }).filter(s => s.trim().length > 0), // content (non-empty)
        fc.integer({ min: 0, max: Date.now() + 86400000 }), // timestamp (valid range)
        (senderId, senderName, content, timestamp) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('localUser', 'Local User');
          
          const message = {
            id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            senderId,
            senderName,
            content,
            timestamp
          };
          
          const formatted = chatManager.formatMessage(message);
          
          // Property: formatted message should contain sender name
          const hasSenderName = formatted.senderName === senderName;
          
          // Property: formatted message should have a valid formatted time (HH:MM format)
          const timePattern = /^\d{2}:\d{2}$/;
          const hasValidTimestamp = timePattern.test(formatted.formattedTime);
          
          // Property: formatted message should have isLocal flag
          const hasIsLocalFlag = typeof formatted.isLocal === 'boolean';
          
          return hasSenderName && hasValidTimestamp && hasIsLocalFlag;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should correctly identify local vs remote messages', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }), // localUserId
        fc.string({ minLength: 1 }), // messageSenderId
        (localUserId, messageSenderId) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser(localUserId, 'Local User');
          
          const message = {
            id: `msg_${Date.now()}`,
            senderId: messageSenderId,
            senderName: 'Sender',
            content: 'Test message',
            timestamp: Date.now()
          };
          
          const formatted = chatManager.formatMessage(message);
          
          // Property: isLocal should be true only when senderId matches localUserId
          return formatted.isLocal === (messageSenderId === localUserId);
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should format timestamp in HH:MM format for any valid timestamp', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: Date.now() + 86400000 * 365 }), // any valid timestamp
        (timestamp) => {
          const formatted = formatTimestamp(timestamp);
          
          // Property: formatted time should match HH:MM pattern
          const timePattern = /^\d{2}:\d{2}$/;
          return timePattern.test(formatted);
        }
      ),
      { numRuns: 100 }
    );
  });
});


/**
 * Property 8: Chat History Persistence
 * For any sequence of messages sent during a session, all messages should be
 * retrievable from the chat history in the order they were sent.
 * Validates: Requirements 4.4
 */
describe('Property 8: Chat History Persistence', () => {
  it('should persist all sent messages in order', () => {
    fc.assert(
      fc.property(
        // Generate array of non-empty message contents
        fc.array(
          fc.string({ minLength: 1 }).filter(s => s.trim().length > 0),
          { minLength: 1, maxLength: 20 }
        ),
        (messageContents) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('user1', 'Test User');
          
          // Send all messages
          const sentMessages = [];
          for (const content of messageContents) {
            const msg = chatManager.sendMessage(content);
            if (msg) {
              sentMessages.push(msg);
            }
          }
          
          // Get history
          const history = chatManager.getHistory();
          
          // Property: all sent messages should be in history
          if (history.length !== sentMessages.length) {
            return false;
          }
          
          // Property: messages should be in the same order
          for (let i = 0; i < sentMessages.length; i++) {
            if (history[i].id !== sentMessages[i].id) {
              return false;
            }
            if (history[i].content !== sentMessages[i].content) {
              return false;
            }
          }
          
          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should maintain message count equal to number of valid messages sent', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.string({ minLength: 1 }).filter(s => s.trim().length > 0),
          { minLength: 0, maxLength: 50 }
        ),
        (messageContents) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('user1', 'Test User');
          
          let validCount = 0;
          for (const content of messageContents) {
            const msg = chatManager.sendMessage(content);
            if (msg) {
              validCount++;
            }
          }
          
          // Property: message count should equal number of successfully sent messages
          return chatManager.getMessageCount() === validCount;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should preserve message content exactly (after trim)', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter(s => s.trim().length > 0),
        (content) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('user1', 'Test User');
          
          const sentMessage = chatManager.sendMessage(content);
          const history = chatManager.getHistory();
          
          // Property: retrieved message content should match trimmed sent content
          return history[0].content === content.trim();
        }
      ),
      { numRuns: 100 }
    );
  });
});


/**
 * Property 9: Chat History Synchronization
 * For any new participant joining a room with existing chat history,
 * they should receive all messages that were sent before they joined.
 * Validates: Requirements 4.5
 */
describe('Property 9: Chat History Synchronization', () => {
  it('should load all history messages for new participant', () => {
    fc.assert(
      fc.property(
        // Generate array of message objects representing existing history
        fc.array(
          fc.record({
            id: fc.string({ minLength: 5, maxLength: 20 }),
            senderId: fc.string({ minLength: 1, maxLength: 10 }),
            senderName: fc.string({ minLength: 1, maxLength: 20 }),
            content: fc.string({ minLength: 1 }).filter(s => s.trim().length > 0),
            timestamp: fc.integer({ min: 1000000000000, max: Date.now() })
          }),
          { minLength: 0, maxLength: 30 }
        ),
        (historyMessages) => {
          // Simulate new participant joining
          const newParticipantChat = new ChatManager();
          newParticipantChat.setLocalUser('newUser', 'New User');
          
          // Load existing history (simulates receiving history on join)
          newParticipantChat.loadHistory(historyMessages);
          
          // Get the loaded history
          const loadedHistory = newParticipantChat.getHistory();
          
          // Property: all history messages should be loaded
          if (loadedHistory.length !== historyMessages.length) {
            return false;
          }
          
          // Property: all message contents should be preserved
          const historyContents = historyMessages.map(m => m.content).sort();
          const loadedContents = loadedHistory.map(m => m.content).sort();
          
          for (let i = 0; i < historyContents.length; i++) {
            if (historyContents[i] !== loadedContents[i]) {
              return false;
            }
          }
          
          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should sort loaded history by timestamp', () => {
    fc.assert(
      fc.property(
        // Generate array of messages with varying timestamps
        fc.array(
          fc.record({
            id: fc.string({ minLength: 5, maxLength: 20 }),
            senderId: fc.string({ minLength: 1, maxLength: 10 }),
            senderName: fc.string({ minLength: 1, maxLength: 20 }),
            content: fc.string({ minLength: 1 }).filter(s => s.trim().length > 0),
            timestamp: fc.integer({ min: 1000000000000, max: 2000000000000 })
          }),
          { minLength: 2, maxLength: 20 }
        ),
        (historyMessages) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('user1', 'User');
          
          // Load history (may be in random order)
          chatManager.loadHistory(historyMessages);
          
          const loadedHistory = chatManager.getHistory();
          
          // Property: messages should be sorted by timestamp (ascending)
          for (let i = 1; i < loadedHistory.length; i++) {
            if (loadedHistory[i].timestamp < loadedHistory[i - 1].timestamp) {
              return false;
            }
          }
          
          return true;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should preserve sender information when loading history', () => {
    fc.assert(
      fc.property(
        // Generate array of messages with unique IDs using uniqueArray
        fc.integer({ min: 1, max: 10 }).chain(count => 
          fc.tuple(
            ...Array.from({ length: count }, (_, i) => 
              fc.record({
                id: fc.constant(`msg_${i}_${Date.now()}`), // Ensure unique IDs
                senderId: fc.string({ minLength: 1, maxLength: 10 }),
                senderName: fc.string({ minLength: 1, maxLength: 20 }),
                content: fc.string({ minLength: 1 }).filter(s => s.trim().length > 0),
                timestamp: fc.integer({ min: 1000000000000, max: Date.now() })
              })
            )
          )
        ),
        (historyMessages) => {
          const chatManager = new ChatManager();
          chatManager.setLocalUser('newUser', 'New User');
          
          chatManager.loadHistory(historyMessages);
          const loadedHistory = chatManager.getHistory();
          
          // Create a map of original messages by id
          const originalById = new Map(historyMessages.map(m => [m.id, m]));
          
          // Property: each loaded message should have correct sender info
          for (const loaded of loadedHistory) {
            const original = originalById.get(loaded.id);
            if (original) {
              if (loaded.senderId !== original.senderId ||
                  loaded.senderName !== original.senderName) {
                return false;
              }
            }
          }
          
          return true;
        }
      ),
      { numRuns: 100 }
    );
  });
});
