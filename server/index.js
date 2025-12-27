const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const RoomManager = require('./roomManager');

const app = express();
const server = http.createServer(app);

// Configure CORS for Socket.IO
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client')));

// Room manager instance
const roomManager = new RoomManager();

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log(`Client connected: ${socket.id}`);

  /**
   * Handle join-room event
   * Creates or joins a room and notifies other participants
   */
  socket.on('join-room', (roomId, userName) => {
    try {
      // Validate inputs
      if (!roomId || typeof roomId !== 'string') {
        socket.emit('error', { message: 'Invalid room ID' });
        return;
      }
      if (!userName || typeof userName !== 'string') {
        socket.emit('error', { message: 'Invalid user name' });
        return;
      }

      const { room, participant, isNewRoom } = roomManager.joinRoom(
        roomId.trim(),
        userName.trim(),
        socket.id
      );

      // Join the Socket.IO room
      socket.join(roomId);

      // Get room info for the joining user
      const roomInfo = roomManager.getRoomInfo(roomId);

      // Send room info to the joining user
      socket.emit('room-joined', {
        roomId: room.id,
        participant,
        participants: roomInfo.participants,
        chatHistory: roomInfo.chatHistory,
        screenSharerId: roomInfo.screenSharerId,
        isNewRoom
      });

      // Notify other participants about the new user
      socket.to(roomId).emit('user-joined', participant);

      console.log(`User ${userName} (${participant.id}) joined room ${roomId}`);
    } catch (error) {
      console.error('Error joining room:', error);
      socket.emit('error', { message: 'Failed to join room' });
    }
  });

  /**
   * Handle leave-room event
   * Removes user from room and notifies other participants
   */
  socket.on('leave-room', () => {
    handleUserLeave(socket);
  });

  /**
   * Handle WebRTC offer
   * Forwards SDP offer to the target peer
   */
  socket.on('offer', (targetId, sdp) => {
    try {
      const roomId = roomManager.getRoomIdBySocketId(socket.id);
      const participant = roomManager.getParticipantBySocketId(socket.id);
      
      if (!roomId || !participant) {
        socket.emit('error', { message: 'Not in a room' });
        return;
      }

      const targetSocketId = roomManager.getSocketIdForParticipant(roomId, targetId);
      if (targetSocketId) {
        io.to(targetSocketId).emit('offer-received', participant.id, sdp);
      }
    } catch (error) {
      console.error('Error forwarding offer:', error);
    }
  });

  /**
   * Handle WebRTC answer
   * Forwards SDP answer to the target peer
   */
  socket.on('answer', (targetId, sdp) => {
    try {
      const roomId = roomManager.getRoomIdBySocketId(socket.id);
      const participant = roomManager.getParticipantBySocketId(socket.id);
      
      if (!roomId || !participant) {
        socket.emit('error', { message: 'Not in a room' });
        return;
      }

      const targetSocketId = roomManager.getSocketIdForParticipant(roomId, targetId);
      if (targetSocketId) {
        io.to(targetSocketId).emit('answer-received', participant.id, sdp);
      }
    } catch (error) {
      console.error('Error forwarding answer:', error);
    }
  });

  /**
   * Handle ICE candidate
   * Forwards ICE candidate to the target peer
   */
  socket.on('ice-candidate', (targetId, candidate) => {
    try {
      const roomId = roomManager.getRoomIdBySocketId(socket.id);
      const participant = roomManager.getParticipantBySocketId(socket.id);
      
      if (!roomId || !participant) {
        socket.emit('error', { message: 'Not in a room' });
        return;
      }

      const targetSocketId = roomManager.getSocketIdForParticipant(roomId, targetId);
      if (targetSocketId) {
        io.to(targetSocketId).emit('ice-candidate-received', participant.id, candidate);
      }
    } catch (error) {
      console.error('Error forwarding ICE candidate:', error);
    }
  });

  /**
   * Handle chat message
   * Broadcasts message to all participants in the room
   */
  socket.on('chat-message', (content) => {
    try {
      const roomId = roomManager.getRoomIdBySocketId(socket.id);
      const participant = roomManager.getParticipantBySocketId(socket.id);
      
      if (!roomId || !participant) {
        socket.emit('error', { message: 'Not in a room' });
        return;
      }

      // Validate message content
      if (!content || typeof content !== 'string' || content.trim().length === 0) {
        socket.emit('error', { message: 'Invalid message content' });
        return;
      }

      const message = roomManager.addChatMessage(
        roomId,
        participant.id,
        participant.name,
        content
      );

      if (message) {
        // Broadcast to all participants in the room (including sender)
        io.to(roomId).emit('chat-message-received', message);
      }
    } catch (error) {
      console.error('Error handling chat message:', error);
    }
  });

  /**
   * Handle screen share start request
   * Checks if another user is already sharing and notifies room
   */
  socket.on('screen-share-start', () => {
    try {
      const roomId = roomManager.getRoomIdBySocketId(socket.id);
      const participant = roomManager.getParticipantBySocketId(socket.id);
      
      if (!roomId || !participant) {
        socket.emit('screen-share-error', { message: 'Not in a room' });
        return;
      }

      const result = roomManager.startScreenShare(roomId, participant.id);
      
      if (result.success) {
        // 通知所有人（包括自己）谁开始了共享
        io.to(roomId).emit('screen-share-started', {
          sharerId: participant.id,
          sharerName: participant.name
        });
        console.log(`User ${participant.name} started screen sharing in room ${roomId}`);
      } else {
        // 通知请求者共享失败
        socket.emit('screen-share-error', {
          message: result.error,
          currentSharerName: result.currentSharerName
        });
      }
    } catch (error) {
      console.error('Error handling screen share start:', error);
      socket.emit('screen-share-error', { message: 'Failed to start screen share' });
    }
  });

  /**
   * Handle screen share stop
   * Notifies room that screen sharing has stopped
   */
  socket.on('screen-share-stop', () => {
    try {
      const roomId = roomManager.getRoomIdBySocketId(socket.id);
      const participant = roomManager.getParticipantBySocketId(socket.id);
      
      if (!roomId || !participant) {
        return;
      }

      const result = roomManager.stopScreenShare(roomId, participant.id);
      
      if (result.success) {
        // 通知所有人共享已停止
        io.to(roomId).emit('screen-share-stopped', {
          sharerId: participant.id,
          sharerName: participant.name
        });
        console.log(`User ${participant.name} stopped screen sharing in room ${roomId}`);
      }
    } catch (error) {
      console.error('Error handling screen share stop:', error);
    }
  });

  /**
   * Handle disconnect
   * Cleans up user from room and notifies others
   */
  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);
    handleUserLeave(socket);
  });
});

/**
 * Handle user leaving (either explicit or disconnect)
 * @param {Socket} socket - The socket instance
 */
function handleUserLeave(socket) {
  const result = roomManager.leaveRoom(socket.id);
  
  if (result) {
    const { roomId, participantId, participant, wasScreenSharing } = result;
    
    // Leave the Socket.IO room
    socket.leave(roomId);
    
    // Notify other participants
    socket.to(roomId).emit('user-left', participantId);
    
    // 如果离开的用户正在共享屏幕，通知其他人
    if (wasScreenSharing) {
      socket.to(roomId).emit('screen-share-stopped', {
        sharerId: participantId,
        sharerName: participant?.name
      });
    }
    
    console.log(`User ${participant?.name} (${participantId}) left room ${roomId}`);
  }
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// Get all rooms endpoint
app.get('/api/rooms', (req, res) => {
  const rooms = roomManager.getAllRooms();
  res.json({ rooms });
});

// Start server
const PORT = process.env.PORT || 3000;

// Only start the server if this file is run directly
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Signaling server running on port ${PORT}`);
  });
}

// Export for testing
module.exports = { app, server, io, roomManager };
