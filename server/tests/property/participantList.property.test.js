const fc = require('fast-check');
const RoomManager = require('../../roomManager');

/**
 * Property-Based Tests for Participant List Consistency
 * Feature: video-chat-room, Property 2: Participant List Consistency
 * Validates: Requirements 1.2, 1.3, 6.2
 */
describe('Participant List Property Tests', () => {
  describe('Property 2: Participant List Consistency', () => {
    /**
     * For any room state, the displayed participant list should exactly match
     * the set of users who have joined and not yet left the room.
     */
    it('should maintain consistent participant list after join/leave operations', () => {
      fc.assert(
        fc.property(
          // Generate a sequence of join/leave operations
          fc.array(
            fc.record({
              action: fc.constantFrom('join', 'leave'),
              userName: fc.string({ minLength: 1, maxLength: 20 }),
              socketId: fc.uuid()
            }),
            { minLength: 1, maxLength: 50 }
          ),
          (operations) => {
            const roomManager = new RoomManager();
            const roomId = 'test-room';
            
            // Track expected participants using socketId as key
            const expectedParticipants = new Map();
            const joinedSockets = [];

            for (const op of operations) {
              if (op.action === 'join') {
                // Join operation
                const result = roomManager.joinRoom(roomId, op.userName, op.socketId);
                expectedParticipants.set(op.socketId, {
                  id: result.participant.id,
                  name: op.userName,
                  socketId: op.socketId
                });
                joinedSockets.push(op.socketId);
              } else if (op.action === 'leave' && joinedSockets.length > 0) {
                // Leave operation - pick a random joined socket
                const socketToLeave = joinedSockets[0];
                joinedSockets.shift();
                roomManager.leaveRoom(socketToLeave);
                expectedParticipants.delete(socketToLeave);
              }
            }

            // Verify participant list matches expected
            const actualParticipants = roomManager.getParticipants(roomId);
            
            // If no participants expected, room might be deleted
            if (expectedParticipants.size === 0) {
              return actualParticipants.length === 0;
            }

            // Check count matches
            if (actualParticipants.length !== expectedParticipants.size) {
              return false;
            }

            // Check each participant exists with correct data
            for (const actual of actualParticipants) {
              const expected = expectedParticipants.get(actual.socketId);
              if (!expected) return false;
              if (actual.name !== expected.name) return false;
              if (actual.socketId !== expected.socketId) return false;
            }

            return true;
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should remove participant from list when they leave', () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.record({
              userName: fc.string({ minLength: 1, maxLength: 20 }),
              socketId: fc.uuid()
            }),
            { minLength: 2, maxLength: 20 }
          ),
          (users) => {
            const roomManager = new RoomManager();
            const roomId = 'test-room';
            
            // Join all users
            const joinedUsers = users.map(user => {
              const result = roomManager.joinRoom(roomId, user.userName, user.socketId);
              return { ...user, participantId: result.participant.id };
            });

            // Verify all joined
            let participants = roomManager.getParticipants(roomId);
            if (participants.length !== users.length) return false;

            // Leave first user
            const leavingUser = joinedUsers[0];
            roomManager.leaveRoom(leavingUser.socketId);

            // Verify participant list no longer contains the left user
            participants = roomManager.getParticipants(roomId);
            
            // Should have one less participant
            if (participants.length !== users.length - 1) return false;

            // Left user should not be in list
            const leftUserInList = participants.some(p => p.socketId === leavingUser.socketId);
            if (leftUserInList) return false;

            // All other users should still be in list
            for (let i = 1; i < joinedUsers.length; i++) {
              const userInList = participants.some(p => p.socketId === joinedUsers[i].socketId);
              if (!userInList) return false;
            }

            return true;
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should show all current participants when user joins (Req 1.2)', () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.record({
              userName: fc.string({ minLength: 1, maxLength: 20 }),
              socketId: fc.uuid()
            }),
            { minLength: 1, maxLength: 20 }
          ),
          (users) => {
            const roomManager = new RoomManager();
            const roomId = 'test-room';
            
            // Join users one by one
            for (let i = 0; i < users.length; i++) {
              const result = roomManager.joinRoom(roomId, users[i].userName, users[i].socketId);
              
              // After each join, participant list should contain all joined users
              const participants = roomManager.getParticipants(roomId);
              
              // Count should match number of joined users
              if (participants.length !== i + 1) return false;
              
              // All previously joined users should be in list
              for (let j = 0; j <= i; j++) {
                const found = participants.some(p => p.socketId === users[j].socketId);
                if (!found) return false;
              }
            }

            return true;
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
