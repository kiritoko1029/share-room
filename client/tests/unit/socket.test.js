/**
 * Unit tests for Socket Client Module
 */

const { 
  SocketClient, 
  ConnectionStatus, 
  reconnectionConfig,
  calculateReconnectionDelay 
} = require('../../js/socket.js');

describe('SocketClient', () => {
  describe('ConnectionStatus', () => {
    it('should have all required status values', () => {
      expect(ConnectionStatus.CONNECTING).toBe('connecting');
      expect(ConnectionStatus.CONNECTED).toBe('connected');
      expect(ConnectionStatus.DISCONNECTED).toBe('disconnected');
      expect(ConnectionStatus.RECONNECTING).toBe('reconnecting');
    });
  });

  describe('reconnectionConfig', () => {
    it('should have correct default values', () => {
      expect(reconnectionConfig.maxAttempts).toBe(5);
      expect(reconnectionConfig.initialDelay).toBe(1000);
      expect(reconnectionConfig.maxDelay).toBe(30000);
      expect(reconnectionConfig.backoffMultiplier).toBe(2);
    });
  });

  describe('calculateReconnectionDelay', () => {
    it('should return initial delay for first attempt', () => {
      const delay = calculateReconnectionDelay(0);
      expect(delay).toBe(1000);
    });

    it('should double delay for each subsequent attempt', () => {
      expect(calculateReconnectionDelay(0)).toBe(1000);
      expect(calculateReconnectionDelay(1)).toBe(2000);
      expect(calculateReconnectionDelay(2)).toBe(4000);
      expect(calculateReconnectionDelay(3)).toBe(8000);
      expect(calculateReconnectionDelay(4)).toBe(16000);
    });

    it('should cap delay at maxDelay', () => {
      // At attempt 5, delay would be 32000, but should be capped at 30000
      expect(calculateReconnectionDelay(5)).toBe(30000);
      expect(calculateReconnectionDelay(10)).toBe(30000);
    });
  });

  describe('SocketClient constructor', () => {
    it('should initialize with default values', () => {
      const client = new SocketClient();
      
      expect(client.serverUrl).toBeNull();
      expect(client.socket).toBeNull();
      expect(client.connectionStatus).toBe(ConnectionStatus.DISCONNECTED);
      expect(client.reconnectAttempts).toBe(0);
      expect(client.currentRoomId).toBeNull();
      expect(client.currentUserName).toBeNull();
    });

    it('should accept server URL in constructor', () => {
      const client = new SocketClient('http://localhost:3000');
      expect(client.serverUrl).toBe('http://localhost:3000');
    });
  });

  describe('SocketClient methods', () => {
    let client;

    beforeEach(() => {
      client = new SocketClient();
    });

    describe('getConnectionStatus', () => {
      it('should return current connection status', () => {
        expect(client.getConnectionStatus()).toBe(ConnectionStatus.DISCONNECTED);
      });
    });

    describe('isConnected', () => {
      it('should return false when not connected', () => {
        expect(client.isConnected()).toBe(false);
      });
    });

    describe('getReconnectAttempts', () => {
      it('should return current reconnect attempt count', () => {
        expect(client.getReconnectAttempts()).toBe(0);
      });
    });

    describe('getSocketId', () => {
      it('should return null when socket is not initialized', () => {
        expect(client.getSocketId()).toBeNull();
      });
    });

    describe('disconnect', () => {
      it('should reset state when called', () => {
        client.currentRoomId = 'test-room';
        client.currentUserName = 'test-user';
        client.reconnectAttempts = 3;
        
        client.disconnect();
        
        expect(client.connectionStatus).toBe(ConnectionStatus.DISCONNECTED);
        expect(client.currentRoomId).toBeNull();
        expect(client.currentUserName).toBeNull();
        expect(client.reconnectAttempts).toBe(0);
      });
    });

    describe('joinRoom without connection', () => {
      it('should call onError when not connected', () => {
        const errorHandler = jest.fn();
        client.onError = errorHandler;
        
        client.joinRoom('room-1', 'user-1');
        
        expect(errorHandler).toHaveBeenCalledWith({ message: 'Not connected to server' });
      });
    });

    describe('leaveRoom without connection', () => {
      it('should not throw when not connected', () => {
        expect(() => client.leaveRoom()).not.toThrow();
      });
    });

    describe('sendOffer without connection', () => {
      it('should not throw when not connected', () => {
        expect(() => client.sendOffer('peer-1', {})).not.toThrow();
      });
    });

    describe('sendAnswer without connection', () => {
      it('should not throw when not connected', () => {
        expect(() => client.sendAnswer('peer-1', {})).not.toThrow();
      });
    });

    describe('sendIceCandidate without connection', () => {
      it('should not throw when not connected', () => {
        expect(() => client.sendIceCandidate('peer-1', {})).not.toThrow();
      });
    });

    describe('sendChatMessage without connection', () => {
      it('should not throw when not connected', () => {
        expect(() => client.sendChatMessage('hello')).not.toThrow();
      });
    });
  });

  describe('SocketClient connection status changes', () => {
    let client;
    let statusChangeHandler;

    beforeEach(() => {
      client = new SocketClient();
      statusChangeHandler = jest.fn();
      client.onConnectionStatusChange = statusChangeHandler;
    });

    it('should notify on status change via _setConnectionStatus', () => {
      // Access private method for testing
      client._setConnectionStatus(ConnectionStatus.CONNECTING);
      
      expect(statusChangeHandler).toHaveBeenCalledWith(
        ConnectionStatus.CONNECTING,
        ConnectionStatus.DISCONNECTED
      );
    });

    it('should not notify when status is the same', () => {
      client._setConnectionStatus(ConnectionStatus.DISCONNECTED);
      
      expect(statusChangeHandler).not.toHaveBeenCalled();
    });
  });
});
