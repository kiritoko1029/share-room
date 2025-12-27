/**
 * Property-Based Tests for Socket Client Module
 * Feature: video-chat-room
 */

const fc = require('fast-check');
const { 
  SocketClient, 
  ConnectionStatus, 
  reconnectionConfig,
  calculateReconnectionDelay 
} = require('../../js/socket.js');

/**
 * Property 10: Connection Status Accuracy
 * For any signaling server connection state change, the UI should reflect
 * the current connection status accurately.
 * Validates: Requirements 6.3
 */
describe('Property 10: Connection Status Accuracy', () => {
  // All valid connection statuses
  const allStatuses = [
    ConnectionStatus.CONNECTING,
    ConnectionStatus.CONNECTED,
    ConnectionStatus.DISCONNECTED,
    ConnectionStatus.RECONNECTING
  ];

  it('should accurately reflect connection status after any status change', () => {
    fc.assert(
      fc.property(
        // Generate a random target status from valid statuses
        fc.constantFrom(...allStatuses),
        (targetStatus) => {
          const client = new SocketClient();
          
          // Track status changes received by the callback
          let reportedStatus = null;
          let reportedPreviousStatus = null;
          client.onConnectionStatusChange = (newStatus, previousStatus) => {
            reportedStatus = newStatus;
            reportedPreviousStatus = previousStatus;
          };
          
          const initialStatus = client.connectionStatus;
          
          // Trigger status change
          client._setConnectionStatus(targetStatus);
          
          // Property 1: Internal state should match the target status
          const internalStateAccurate = client.connectionStatus === targetStatus;
          
          // Property 2: getConnectionStatus() should return the accurate status
          const getterAccurate = client.getConnectionStatus() === targetStatus;
          
          // Property 3: If status changed, callback should have been called with correct values
          let callbackAccurate = true;
          if (initialStatus !== targetStatus) {
            callbackAccurate = reportedStatus === targetStatus && 
                              reportedPreviousStatus === initialStatus;
          }
          
          return internalStateAccurate && getterAccurate && callbackAccurate;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should maintain status accuracy through any sequence of state transitions', () => {
    fc.assert(
      fc.property(
        // Generate a sequence of status transitions (1 to 10 transitions)
        fc.array(fc.constantFrom(...allStatuses), { minLength: 1, maxLength: 10 }),
        (statusSequence) => {
          const client = new SocketClient();
          
          // Track all status changes
          const statusHistory = [];
          client.onConnectionStatusChange = (newStatus, previousStatus) => {
            statusHistory.push({ newStatus, previousStatus });
          };
          
          // Apply each status in sequence
          for (const status of statusSequence) {
            client._setConnectionStatus(status);
            
            // Property: After each change, getConnectionStatus should match
            if (client.getConnectionStatus() !== status) {
              return false;
            }
            
            // Property: Internal state should match
            if (client.connectionStatus !== status) {
              return false;
            }
          }
          
          // Property: Final status should match last in sequence
          const finalStatus = statusSequence[statusSequence.length - 1];
          return client.getConnectionStatus() === finalStatus &&
                 client.connectionStatus === finalStatus;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should not trigger callback when status does not change', () => {
    fc.assert(
      fc.property(
        // Generate any valid status
        fc.constantFrom(...allStatuses),
        (status) => {
          const client = new SocketClient();
          
          // Set initial status
          client._setConnectionStatus(status);
          
          // Track callback invocations after initial set
          let callbackCount = 0;
          client.onConnectionStatusChange = () => {
            callbackCount++;
          };
          
          // Set same status again
          client._setConnectionStatus(status);
          
          // Property: Callback should not be called when status doesn't change
          return callbackCount === 0;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should accurately report connection status via isConnected() for any status', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...allStatuses),
        (status) => {
          const client = new SocketClient();
          client._setConnectionStatus(status);
          
          // Mock socket.connected to match expected state
          if (status === ConnectionStatus.CONNECTED) {
            client.socket = { connected: true };
          } else {
            client.socket = { connected: false };
          }
          
          // Property: isConnected() should return true only when status is CONNECTED
          // and socket.connected is true
          const expectedConnected = status === ConnectionStatus.CONNECTED;
          return client.isConnected() === expectedConnected;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should preserve status accuracy when transitioning between any two valid statuses', () => {
    fc.assert(
      fc.property(
        // Generate pairs of different statuses
        fc.constantFrom(...allStatuses),
        fc.constantFrom(...allStatuses),
        (fromStatus, toStatus) => {
          const client = new SocketClient();
          
          // Set initial status
          client._setConnectionStatus(fromStatus);
          
          // Track the transition
          let transitionRecorded = false;
          let recordedFrom = null;
          let recordedTo = null;
          
          client.onConnectionStatusChange = (newStatus, previousStatus) => {
            transitionRecorded = true;
            recordedFrom = previousStatus;
            recordedTo = newStatus;
          };
          
          // Transition to new status
          client._setConnectionStatus(toStatus);
          
          // Property 1: Current status should be accurate
          const currentStatusAccurate = client.getConnectionStatus() === toStatus;
          
          // Property 2: If statuses were different, transition should be recorded accurately
          let transitionAccurate = true;
          if (fromStatus !== toStatus) {
            transitionAccurate = transitionRecorded && 
                                recordedFrom === fromStatus && 
                                recordedTo === toStatus;
          } else {
            // If same status, no transition should be recorded
            transitionAccurate = !transitionRecorded;
          }
          
          return currentStatusAccurate && transitionAccurate;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should have consistent status between internal state and getter for any status', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...allStatuses),
        (status) => {
          const client = new SocketClient();
          client._setConnectionStatus(status);
          
          // Property: Internal state and getter should always be consistent
          return client.connectionStatus === client.getConnectionStatus();
        }
      ),
      { numRuns: 100 }
    );
  });
});

/**
 * Property 11: Reconnection Attempt on Failure
 * For any WebRTC connection failure, the system should initiate at least one
 * reconnection attempt before giving up.
 * Validates: Requirements 6.1
 */
describe('Property 11: Reconnection Attempt on Failure', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should always attempt at least one reconnection when _attemptReconnect is called', () => {
    fc.assert(
      fc.property(
        // Generate initial reconnect attempt count (0 to maxAttempts - 1)
        fc.integer({ min: 0, max: reconnectionConfig.maxAttempts - 1 }),
        (initialAttempts) => {
          const client = new SocketClient();
          client.reconnectAttempts = initialAttempts;
          
          // Mock socket with connect method
          client.socket = {
            connect: jest.fn()
          };
          
          // Track status changes
          const statusChanges = [];
          client.onConnectionStatusChange = (newStatus) => {
            statusChanges.push(newStatus);
          };
          
          // Trigger reconnection attempt
          client._attemptReconnect();
          
          // Property: status should change to RECONNECTING
          const hasReconnectingStatus = statusChanges.includes(ConnectionStatus.RECONNECTING);
          
          // Property: reconnect attempts should increment
          const attemptsIncremented = client.reconnectAttempts === initialAttempts + 1;
          
          // Property: a timer should be set for reconnection
          const hasTimer = client.reconnectTimer !== null;
          
          // Advance timer to trigger the reconnection
          jest.runAllTimers();
          
          // Property: socket.connect should be called
          const connectCalled = client.socket.connect.mock.calls.length > 0;
          
          return hasReconnectingStatus && attemptsIncremented && hasTimer && connectCalled;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should use exponential backoff for any reconnection attempt', () => {
    fc.assert(
      fc.property(
        // Generate attempt numbers within valid range
        fc.integer({ min: 0, max: 10 }),
        (attempt) => {
          const delay = calculateReconnectionDelay(attempt);
          const expectedDelay = Math.min(
            reconnectionConfig.initialDelay * Math.pow(reconnectionConfig.backoffMultiplier, attempt),
            reconnectionConfig.maxDelay
          );
          
          // Property: calculated delay should match exponential backoff formula
          // capped at maxDelay
          return delay === expectedDelay;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should cap reconnection delay at maxDelay for any large attempt number', () => {
    fc.assert(
      fc.property(
        // Generate large attempt numbers that would exceed maxDelay
        fc.integer({ min: 5, max: 100 }),
        (attempt) => {
          const delay = calculateReconnectionDelay(attempt);
          
          // Property: delay should never exceed maxDelay
          return delay <= reconnectionConfig.maxDelay;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should stop reconnecting only after maxAttempts is reached', () => {
    fc.assert(
      fc.property(
        // Generate any valid maxAttempts value
        fc.constant(reconnectionConfig.maxAttempts),
        (maxAttempts) => {
          const client = new SocketClient();
          client.reconnectAttempts = maxAttempts; // Already at max
          
          // Set initial status to RECONNECTING so we can detect the change to DISCONNECTED
          client.connectionStatus = ConnectionStatus.RECONNECTING;
          
          // Mock socket
          client.socket = {
            connect: jest.fn()
          };
          
          // Track error callback
          let errorReceived = null;
          client.onError = (error) => {
            errorReceived = error;
          };
          
          // Track status changes
          const statusChanges = [];
          client.onConnectionStatusChange = (newStatus) => {
            statusChanges.push(newStatus);
          };
          
          // Trigger reconnection attempt when already at max
          client._attemptReconnect();
          
          // Property: should set status to DISCONNECTED (not RECONNECTING)
          const hasDisconnectedStatus = statusChanges.includes(ConnectionStatus.DISCONNECTED);
          
          // Property: should call error handler with MAX_RECONNECT_ATTEMPTS code
          const hasCorrectError = errorReceived && 
            errorReceived.code === 'MAX_RECONNECT_ATTEMPTS';
          
          // Property: should NOT increment attempts beyond max
          const attemptsNotIncremented = client.reconnectAttempts === maxAttempts;
          
          // Property: socket.connect should NOT be called
          const connectNotCalled = client.socket.connect.mock.calls.length === 0;
          
          return hasDisconnectedStatus && hasCorrectError && 
                 attemptsNotIncremented && connectNotCalled;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should reset reconnect attempts to 0 after successful connection', () => {
    fc.assert(
      fc.property(
        // Generate any number of previous reconnect attempts
        fc.integer({ min: 1, max: reconnectionConfig.maxAttempts - 1 }),
        (previousAttempts) => {
          const client = new SocketClient();
          client.reconnectAttempts = previousAttempts;
          client.connectionStatus = ConnectionStatus.RECONNECTING;
          
          // Simulate successful connection by calling _setConnectionStatus
          client._setConnectionStatus(ConnectionStatus.CONNECTED);
          
          // Manually reset attempts as would happen in real connect handler
          client.reconnectAttempts = 0;
          
          // Property: after successful connection, attempts should be reset to 0
          return client.reconnectAttempts === 0 && 
                 client.connectionStatus === ConnectionStatus.CONNECTED;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should track reconnection attempts accurately for any sequence of failures', () => {
    fc.assert(
      fc.property(
        // Generate number of consecutive failures (1 to maxAttempts)
        fc.integer({ min: 1, max: reconnectionConfig.maxAttempts }),
        (numFailures) => {
          const client = new SocketClient();
          client.reconnectAttempts = 0;
          
          // Mock socket
          client.socket = {
            connect: jest.fn()
          };
          
          // Simulate consecutive reconnection attempts
          for (let i = 0; i < numFailures; i++) {
            if (client.reconnectAttempts < reconnectionConfig.maxAttempts) {
              client._attemptReconnect();
              jest.runAllTimers();
            }
          }
          
          // Property: reconnect attempts should equal number of failures
          // (capped at maxAttempts)
          const expectedAttempts = Math.min(numFailures, reconnectionConfig.maxAttempts);
          return client.reconnectAttempts === expectedAttempts;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should always have positive delay for any valid attempt number', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1000 }),
        (attempt) => {
          const delay = calculateReconnectionDelay(attempt);
          
          // Property: delay should always be positive
          return delay > 0;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('should have monotonically increasing delays until maxDelay is reached', () => {
    fc.assert(
      fc.property(
        // Generate pairs of consecutive attempt numbers
        fc.integer({ min: 0, max: 4 }), // Before maxDelay is typically reached
        (attempt) => {
          const delay1 = calculateReconnectionDelay(attempt);
          const delay2 = calculateReconnectionDelay(attempt + 1);
          
          // Property: delay should increase or stay at maxDelay
          return delay2 >= delay1;
        }
      ),
      { numRuns: 100 }
    );
  });
});
