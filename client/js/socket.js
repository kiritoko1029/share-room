/**
 * Socket Client Module
 * Manages Socket.IO connection to the signaling server
 */

/**
 * Connection status constants
 */
const ConnectionStatus = {
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  DISCONNECTED: 'disconnected',
  RECONNECTING: 'reconnecting'
};

/**
 * Reconnection configuration
 */
const reconnectionConfig = {
  maxAttempts: 5,
  initialDelay: 1000,  // 1 second
  maxDelay: 30000,     // 30 seconds
  backoffMultiplier: 2
};

/**
 * Calculate reconnection delay with exponential backoff
 * @param {number} attempt - Current attempt number (0-indexed)
 * @returns {number} Delay in milliseconds
 */
function calculateReconnectionDelay(attempt) {
  const delay = reconnectionConfig.initialDelay * 
    Math.pow(reconnectionConfig.backoffMultiplier, attempt);
  return Math.min(delay, reconnectionConfig.maxDelay);
}

class SocketClient {
  constructor(serverUrl = null) {
    this.serverUrl = serverUrl;
    this.socket = null;
    this.connectionStatus = ConnectionStatus.DISCONNECTED;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.currentRoomId = null;
    this.currentUserName = null;
    
    // Event callbacks
    this.onConnectionStatusChange = null;
    this.onRoomJoined = null;
    this.onUserJoined = null;
    this.onUserLeft = null;
    this.onOfferReceived = null;
    this.onAnswerReceived = null;
    this.onIceCandidateReceived = null;
    this.onChatMessageReceived = null;
    this.onScreenShareStarted = null;
    this.onScreenShareStopped = null;
    this.onScreenShareError = null;
    this.onError = null;
  }

  /**
   * Connect to the signaling server
   * @param {string} serverUrl - Optional server URL (uses default if not provided)
   * @returns {Promise<void>}
   */
  connect(serverUrl = null) {
    return new Promise((resolve, reject) => {
      if (serverUrl) {
        this.serverUrl = serverUrl;
      }

      // Use io from Socket.IO client library
      /* eslint-disable no-undef */
      if (typeof io === 'undefined') {
        reject(new Error('Socket.IO client library not loaded'));
        return;
      }

      this._setConnectionStatus(ConnectionStatus.CONNECTING);

      const options = {
        reconnection: false, // We handle reconnection manually
        timeout: 10000
      };

      this.socket = this.serverUrl ? io(this.serverUrl, options) : io(options);
      /* eslint-enable no-undef */

      this._setupEventListeners();

      // Handle initial connection
      this.socket.once('connect', () => {
        this._setConnectionStatus(ConnectionStatus.CONNECTED);
        this.reconnectAttempts = 0;
        resolve();
      });

      this.socket.once('connect_error', (error) => {
        this._setConnectionStatus(ConnectionStatus.DISCONNECTED);
        reject(error);
      });
    });
  }

  /**
   * Set up all socket event listeners
   * @private
   */
  _setupEventListeners() {
    if (!this.socket) return;

    // Connection events
    this.socket.on('connect', () => {
      this._setConnectionStatus(ConnectionStatus.CONNECTED);
      this.reconnectAttempts = 0;
      this._clearReconnectTimer();
    });

    this.socket.on('disconnect', (reason) => {
      this._setConnectionStatus(ConnectionStatus.DISCONNECTED);
      
      // Auto-reconnect for certain disconnect reasons
      if (reason === 'io server disconnect') {
        // Server disconnected us, don't auto-reconnect
        return;
      }
      
      this._attemptReconnect();
    });

    this.socket.on('connect_error', () => {
      if (this.connectionStatus === ConnectionStatus.RECONNECTING) {
        this._attemptReconnect();
      }
    });

    // Room events
    this.socket.on('room-joined', (data) => {
      if (this.onRoomJoined) {
        this.onRoomJoined(data);
      }
    });

    this.socket.on('user-joined', (participant) => {
      if (this.onUserJoined) {
        this.onUserJoined(participant);
      }
    });

    this.socket.on('user-left', (userId) => {
      if (this.onUserLeft) {
        this.onUserLeft(userId);
      }
    });

    // WebRTC signaling events
    this.socket.on('offer-received', (fromId, sdp) => {
      if (this.onOfferReceived) {
        this.onOfferReceived(fromId, sdp);
      }
    });

    this.socket.on('answer-received', (fromId, sdp) => {
      if (this.onAnswerReceived) {
        this.onAnswerReceived(fromId, sdp);
      }
    });

    this.socket.on('ice-candidate-received', (fromId, candidate) => {
      if (this.onIceCandidateReceived) {
        this.onIceCandidateReceived(fromId, candidate);
      }
    });

    // Chat events
    this.socket.on('chat-message-received', (message) => {
      if (this.onChatMessageReceived) {
        this.onChatMessageReceived(message);
      }
    });

    // Screen share events
    this.socket.on('screen-share-started', (data) => {
      if (this.onScreenShareStarted) {
        this.onScreenShareStarted(data);
      }
    });

    this.socket.on('screen-share-stopped', (data) => {
      if (this.onScreenShareStopped) {
        this.onScreenShareStopped(data);
      }
    });

    this.socket.on('screen-share-error', (error) => {
      if (this.onScreenShareError) {
        this.onScreenShareError(error);
      }
    });

    // Error events
    this.socket.on('error', (error) => {
      if (this.onError) {
        this.onError(error);
      }
    });
  }


  /**
   * Update connection status and notify listeners
   * @param {string} status - New connection status
   * @private
   */
  _setConnectionStatus(status) {
    const previousStatus = this.connectionStatus;
    this.connectionStatus = status;
    
    if (this.onConnectionStatusChange && previousStatus !== status) {
      this.onConnectionStatusChange(status, previousStatus);
    }
  }

  /**
   * Attempt to reconnect with exponential backoff
   * @private
   */
  _attemptReconnect() {
    if (this.reconnectAttempts >= reconnectionConfig.maxAttempts) {
      this._setConnectionStatus(ConnectionStatus.DISCONNECTED);
      if (this.onError) {
        this.onError({ 
          message: 'Failed to reconnect after maximum attempts',
          code: 'MAX_RECONNECT_ATTEMPTS'
        });
      }
      return;
    }

    this._setConnectionStatus(ConnectionStatus.RECONNECTING);
    
    const delay = calculateReconnectionDelay(this.reconnectAttempts);
    this.reconnectAttempts++;

    this._clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      if (this.socket) {
        this.socket.connect();
      }
    }, delay);
  }

  /**
   * Clear the reconnection timer
   * @private
   */
  _clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /**
   * Get current connection status
   * @returns {string} Current connection status
   */
  getConnectionStatus() {
    return this.connectionStatus;
  }

  /**
   * Check if currently connected
   * @returns {boolean} Whether connected
   */
  isConnected() {
    return this.connectionStatus === ConnectionStatus.CONNECTED && 
           this.socket && 
           this.socket.connected;
  }

  /**
   * Get current reconnect attempt count
   * @returns {number} Number of reconnect attempts
   */
  getReconnectAttempts() {
    return this.reconnectAttempts;
  }

  /**
   * Manually trigger reconnection
   */
  reconnect() {
    this.reconnectAttempts = 0;
    this._attemptReconnect();
  }

  /**
   * Join a room
   * @param {string} roomId - The room ID to join
   * @param {string} userName - The user's display name
   */
  joinRoom(roomId, userName) {
    if (!this.isConnected()) {
      if (this.onError) {
        this.onError({ message: 'Not connected to server' });
      }
      return;
    }

    this.currentRoomId = roomId;
    this.currentUserName = userName;
    this.socket.emit('join-room', roomId, userName);
  }

  /**
   * Leave the current room
   */
  leaveRoom() {
    if (!this.isConnected()) {
      return;
    }

    this.socket.emit('leave-room');
    this.currentRoomId = null;
    this.currentUserName = null;
  }

  /**
   * Check if currently in a room
   * @returns {boolean} Whether in a room
   */
  isInRoom() {
    return this.currentRoomId !== null;
  }

  /**
   * Send a WebRTC offer to a peer
   * @param {string} targetId - The target peer's ID
   * @param {RTCSessionDescriptionInit} sdp - The offer SDP
   */
  sendOffer(targetId, sdp) {
    if (!this.isConnected() || !this.isInRoom()) {
      console.warn('[Socket] Cannot send offer: not connected or not in room');
      return;
    }
    this.socket.emit('offer', targetId, sdp);
  }

  /**
   * Send a WebRTC answer to a peer
   * @param {string} targetId - The target peer's ID
   * @param {RTCSessionDescriptionInit} sdp - The answer SDP
   */
  sendAnswer(targetId, sdp) {
    if (!this.isConnected() || !this.isInRoom()) {
      console.warn('[Socket] Cannot send answer: not connected or not in room');
      return;
    }
    this.socket.emit('answer', targetId, sdp);
  }

  /**
   * Send an ICE candidate to a peer
   * @param {string} targetId - The target peer's ID
   * @param {RTCIceCandidateInit} candidate - The ICE candidate
   */
  sendIceCandidate(targetId, candidate) {
    if (!this.isConnected() || !this.isInRoom()) {
      return; // 静默失败，ICE candidate 丢失通常不是致命的
    }
    this.socket.emit('ice-candidate', targetId, candidate);
  }

  /**
   * Send a chat message
   * @param {string} content - The message content
   */
  sendChatMessage(content) {
    if (!this.isConnected() || !this.isInRoom()) {
      console.warn('[Socket] Cannot send message: not connected or not in room');
      return;
    }
    this.socket.emit('chat-message', content);
  }

  /**
   * Notify server that screen sharing has started
   */
  startScreenShare() {
    if (!this.isConnected()) {
      return;
    }
    this.socket.emit('screen-share-start');
  }

  /**
   * Notify server that screen sharing has stopped
   */
  stopScreenShare() {
    if (!this.isConnected()) {
      return;
    }
    this.socket.emit('screen-share-stop');
  }

  /**
   * Disconnect from the server
   */
  disconnect() {
    this._clearReconnectTimer();
    
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    
    this._setConnectionStatus(ConnectionStatus.DISCONNECTED);
    this.currentRoomId = null;
    this.currentUserName = null;
    this.reconnectAttempts = 0;
  }

  /**
   * Get the socket ID
   * @returns {string|null} The socket ID or null if not connected
   */
  getSocketId() {
    return this.socket ? this.socket.id : null;
  }
}

// Export for use in other modules (CommonJS for testing, global for browser)
/* eslint-disable no-undef */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { 
    SocketClient, 
    ConnectionStatus, 
    reconnectionConfig,
    calculateReconnectionDelay
  };
}
/* eslint-enable no-undef */
