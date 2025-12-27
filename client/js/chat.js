/**
 * Chat Manager Module
 * Manages text chat functionality for video chat room
 */

/**
 * Generate a unique message ID
 * @returns {string} A unique ID
 */
function generateMessageId() {
  return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Validate if a message content is valid (non-empty, non-whitespace)
 * @param {string} content - The message content to validate
 * @returns {boolean} Whether the content is valid
 */
function isValidMessageContent(content) {
  if (typeof content !== 'string') {
    return false;
  }
  return content.trim().length > 0;
}

/**
 * Format a timestamp for display
 * @param {number} timestamp - Unix timestamp in milliseconds
 * @returns {string} Formatted time string (HH:MM)
 */
function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

class ChatManager {
  constructor() {
    this.messages = [];
    this.localUserId = null;
    this.localUserName = null;
    
    // Event callbacks
    this.onMessageReceived = null;
    this.onSendMessage = null;
  }

  /**
   * Set the local user information
   * @param {string} userId - The local user's ID
   * @param {string} userName - The local user's display name
   */
  setLocalUser(userId, userName) {
    this.localUserId = userId;
    this.localUserName = userName;
  }

  /**
   * Send a chat message
   * @param {string} content - The message content
   * @returns {Object|null} The created message object, or null if invalid
   */
  sendMessage(content) {
    // Validate message content
    if (!isValidMessageContent(content)) {
      return null;
    }

    const message = {
      id: generateMessageId(),
      senderId: this.localUserId,
      senderName: this.localUserName,
      content: content.trim(),
      timestamp: Date.now()
    };

    // 不在本地添加消息，等待服务器广播回来
    // 这样可以避免重复显示，并确保消息顺序一致

    // Trigger send callback for socket transmission
    if (this.onSendMessage) {
      this.onSendMessage(message);
    }

    // 不再触发 onMessageReceived，等服务器广播回来后由 receiveMessage 处理

    return message;
  }

  /**
   * Receive a chat message from another participant
   * @param {Object} message - The received message object
   */
  receiveMessage(message) {
    if (!message || !message.id) {
      return;
    }

    // Avoid duplicate messages
    const exists = this.messages.some(m => m.id === message.id);
    if (exists) {
      return;
    }

    // Ensure message has required fields
    const normalizedMessage = {
      id: message.id,
      senderId: message.senderId || 'unknown',
      senderName: message.senderName || 'Unknown',
      content: message.content || '',
      timestamp: message.timestamp || Date.now()
    };

    this.messages.push(normalizedMessage);

    // Trigger callback for UI update
    if (this.onMessageReceived) {
      this.onMessageReceived(normalizedMessage);
    }
  }

  /**
   * Load chat history (e.g., when joining a room)
   * @param {Array} history - Array of message objects
   */
  loadHistory(history) {
    if (!Array.isArray(history)) {
      return;
    }

    // Clear existing messages and load new history
    this.messages = [];
    
    history.forEach(message => {
      if (message && message.id) {
        const normalizedMessage = {
          id: message.id,
          senderId: message.senderId || 'unknown',
          senderName: message.senderName || 'Unknown',
          content: message.content || '',
          timestamp: message.timestamp || Date.now()
        };
        this.messages.push(normalizedMessage);
      }
    });

    // Sort by timestamp to ensure correct order
    this.messages.sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Get all chat history
   * @returns {Array} Array of all messages
   */
  getHistory() {
    return [...this.messages];
  }

  /**
   * Get the number of messages
   * @returns {number} Message count
   */
  getMessageCount() {
    return this.messages.length;
  }

  /**
   * Format a message for display
   * @param {Object} message - The message object
   * @returns {Object} Formatted message with display-ready fields
   */
  formatMessage(message) {
    return {
      ...message,
      formattedTime: formatTimestamp(message.timestamp),
      isLocal: message.senderId === this.localUserId
    };
  }

  /**
   * Clear all messages
   */
  clear() {
    this.messages = [];
  }
}

// Export for use in other modules (CommonJS for testing, global for browser)
/* eslint-disable no-undef */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { 
    ChatManager, 
    generateMessageId, 
    isValidMessageContent, 
    formatTimestamp 
  };
}
/* eslint-enable no-undef */
