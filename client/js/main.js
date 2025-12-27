/**
 * Main Application Entry Point
 * Integrates all modules and manages application lifecycle
 */

/* global WebRTCManager, ChatManager, SocketClient, UIController, ConnectionStatus */

(function () {
  "use strict";

  // Application state
  const appState = {
    isInitialized: false,
    currentUserId: null,
    currentUserName: null,
    currentRoomId: null,
    participants: new Map(),
    isAudioMuted: false,
    isVideoOff: false,
    isScreenSharing: false,
    currentScreenSharerId: null, // 当前正在共享屏幕的用户 ID
    screenShareSettings: {
      resolution: "1080p",
      frameRate: 30,
      maxBitrateKbps: null, // null = auto; number = max video bitrate in kbps
      audio: true, // 默认共享系统音频
    },
  };

  // Module instances
  let webrtcManager = null;
  let chatManager = null;
  let socketClient = null;

  // Prevent double-offer races when we manually create/send offers.
  const suppressNegotiationNeeded = new Set();

  /**
   * Initialize the application
   */
  async function init() {
    if (appState.isInitialized) {
      return;
    }

    // Initialize UI
    UIController.init();

    // Initialize modules
    webrtcManager = new WebRTCManager();
    chatManager = new ChatManager();
    socketClient = new SocketClient();

    // Load persisted screen share settings (stored by WebRTCManager in localStorage)
    // so the settings modal reflects the user's last choice after refresh.
    appState.screenShareSettings = webrtcManager.getScreenShareSettings();

    // Set up event handlers
    setupSocketEvents();
    setupWebRTCEvents();
    setupChatEvents();
    setupUIEvents();

    // 从 URL 读取房间号和用户名
    const roomIdFromUrl = getRoomIdFromUrl();
    const userNameFromUrl = getUserNameFromUrl();

    if (roomIdFromUrl) {
      UIController.setRoomIdInput(roomIdFromUrl);
    }
    if (userNameFromUrl) {
      UIController.setUserNameInput(userNameFromUrl);
    }

    // Connect to signaling server
    try {
      UIController.updateConnectionStatus("connecting");
      await socketClient.connect();
      UIController.updateConnectionStatus("connected");

      // 如果 URL 中同时有房间号和用户名，自动加入房间
      if (roomIdFromUrl && userNameFromUrl) {
        console.log(
          "[Main] Auto-joining room from URL:",
          roomIdFromUrl,
          "as",
          userNameFromUrl,
        );
        appState.currentUserName = userNameFromUrl;
        appState.isAudioMuted = true;
        appState.isVideoOff = true;
        UIController.updateMuteButton(true);
        UIController.updateVideoButton(true);
        socketClient.joinRoom(roomIdFromUrl, userNameFromUrl);
      }
    } catch (error) {
      handleConnectionError(error);
    }

    appState.isInitialized = true;
  }

  /**
   * Get room ID from URL hash or query parameter
   * @returns {string|null}
   */
  function getRoomIdFromUrl() {
    // 优先从 hash 读取 (例如: /#room=ABC123)
    const hash = window.location.hash;
    if (hash) {
      const match = hash.match(/room=([^&]+)/);
      if (match) {
        return decodeURIComponent(match[1]);
      }
    }

    // 其次从 query parameter 读取 (例如: ?room=ABC123)
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    if (roomParam) {
      return roomParam;
    }

    return null;
  }

  /**
   * Get user name from URL query parameter
   * @returns {string|null}
   */
  function getUserNameFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const userParam = params.get("user");
    if (userParam) {
      return decodeURIComponent(userParam);
    }
    return null;
  }

  /**
   * Update URL with room ID and optionally user name
   * @param {string} roomId
   * @param {string} [userName]
   */
  function updateUrlWithRoomId(roomId, userName) {
    let newUrl = `${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
    if (userName) {
      newUrl += `&user=${encodeURIComponent(userName)}`;
    }
    window.history.pushState({ roomId, userName }, "", newUrl);
  }

  /**
   * Clear room ID from URL
   */
  function clearRoomIdFromUrl() {
    window.history.pushState({}, "", window.location.pathname);
  }

  /**
   * Copy room link to clipboard
   */
  async function copyRoomLink() {
    if (!appState.currentRoomId) {
      UIController.showNotification("当前不在房间中", "error");
      return;
    }

    const roomLink = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(appState.currentRoomId)}`;

    try {
      await navigator.clipboard.writeText(roomLink);
      UIController.showNotification("房间链接已复制到剪贴板", "success");
    } catch (error) {
      // Fallback for browsers that don't support clipboard API
      const textArea = document.createElement("textarea");
      textArea.value = roomLink;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
      UIController.showNotification("房间链接已复制到剪贴板", "success");
    }
  }

  // 暴露复制链接函数到全局
  window.copyRoomLink = copyRoomLink;

  /**
   * Set up Socket.IO event handlers
   */
  function setupSocketEvents() {
    // Connection status changes
    socketClient.onConnectionStatusChange = (status) => {
      UIController.updateConnectionStatus(status);

      if (status === ConnectionStatus.DISCONNECTED) {
        UIController.showNotification("与服务器的连接已断开", "error");
      } else if (status === ConnectionStatus.RECONNECTING) {
        UIController.showNotification("正在尝试重新连接...", "info");
      } else if (
        status === ConnectionStatus.CONNECTED &&
        appState.currentRoomId
      ) {
        UIController.showNotification("已重新连接", "success");
      }
    };

    // Room joined successfully
    socketClient.onRoomJoined = async (data) => {
      // 服务器返回的是 participant 对象，从中获取用户 ID
      appState.currentUserId = data.participant.id;
      appState.currentRoomId = data.roomId;

      UIController.setCurrentUserId(data.participant.id);
      chatManager.setLocalUser(data.participant.id, appState.currentUserName);

      // 设置 WebRTC 的本地用户 ID（用于 Perfect Negotiation）
      webrtcManager.setLocalUserId(data.participant.id);

      // Load chat history
      if (data.chatHistory && data.chatHistory.length > 0) {
        chatManager.loadHistory(data.chatHistory);
        UIController.loadChatHistory(chatManager.getHistory());
      }

      // Update participants list
      if (data.participants) {
        data.participants.forEach((p) => {
          appState.participants.set(p.id, p);
        });
        UIController.showParticipantList(
          Array.from(appState.participants.values()),
        );
      }

      // Show chat room UI
      UIController.showChatRoom();
      UIController.showNotification(`已加入房间: ${data.roomId}`, "success");

      // 更新 URL 显示房间号和用户名
      updateUrlWithRoomId(data.roomId, appState.currentUserName);

      // 显示房间信息栏
      UIController.showRoomInfo(data.roomId);

      // 获取当前屏幕共享状态
      if (data.screenSharerId) {
        appState.currentScreenSharerId = data.screenSharerId;
        const sharer = appState.participants.get(data.screenSharerId);
        if (sharer && data.screenSharerId !== appState.currentUserId) {
          UIController.showNotification(`${sharer.name} 正在共享屏幕`, "info");
        }
      }

      // Create peer connections for existing participants (excluding self)
      // 如果房间中有屏幕共享者，不要向屏幕共享者发送 offer，等待屏幕共享者主动发送
      // 这样可以避免 offer collision，确保屏幕共享流能正确传输
      const otherParticipants = data.participants.filter(
        (p) => p.id !== appState.currentUserId,
      );
      for (const participant of otherParticipants) {
        // 如果这个参与者是屏幕共享者，跳过，等待他们发送 offer
        if (participant.id === data.screenSharerId) {
          console.log(
            "[Main] Skipping offer to screen sharer, waiting for their offer:",
            participant.id,
          );
          continue;
        }
        await createPeerConnectionAndOffer(participant.id);
      }
    };

    // New user joined
    socketClient.onUserJoined = async (participant) => {
      appState.participants.set(participant.id, participant);
      UIController.showParticipantList(
        Array.from(appState.participants.values()),
      );
      UIController.showNotification(`${participant.name} 加入了房间`, "info");

      // 如果当前用户正在共享屏幕，主动向新用户发送 offer
      // 这样新用户可以立即看到屏幕共享内容
      if (appState.isScreenSharing && webrtcManager.screenStream) {
        console.log(
          "[Main] Currently sharing screen, creating connection to new user:",
          participant.id,
        );
        await createPeerConnectionAndOffer(participant.id);
      }
      // 否则，新用户会向现有用户发送 offer，我们只需等待接收 offer
    };

    // User left
    socketClient.onUserLeft = (userId) => {
      const participant = appState.participants.get(userId);
      if (participant) {
        UIController.showNotification(`${participant.name} 离开了房间`, "info");
      }

      appState.participants.delete(userId);
      UIController.showParticipantList(
        Array.from(appState.participants.values()),
      );
      UIController.removeVideoElement(userId);
      webrtcManager.closePeerConnection(userId);
    };

    // WebRTC signaling: offer received
    socketClient.onOfferReceived = async (fromId, sdp) => {
      console.log(`[Main] Received offer from ${fromId}`);
      try {
        const answer = await webrtcManager.handleOffer(fromId, sdp);
        // Perfect Negotiation: answer 可能为 null（如果 offer 被忽略）
        if (answer) {
          socketClient.sendAnswer(fromId, answer);
          console.log(`[Main] Sent answer to ${fromId}`);
        } else {
          console.log(
            `[Main] Offer from ${fromId} was ignored (Perfect Negotiation)`,
          );
        }
      } catch (error) {
        console.error("[Main] Error handling offer:", error);
        handleWebRTCError(error, "offer");
      }
    };

    // WebRTC signaling: answer received
    socketClient.onAnswerReceived = async (fromId, sdp) => {
      console.log(`[Main] Received answer from ${fromId}`);
      try {
        await webrtcManager.handleAnswer(fromId, sdp);
        console.log(`[Main] Processed answer from ${fromId}`);
      } catch (error) {
        console.error("[Main] Error handling answer:", error);
        handleWebRTCError(error, "answer");
      }
    };

    // WebRTC signaling: ICE candidate received
    socketClient.onIceCandidateReceived = async (fromId, candidate) => {
      try {
        // 总是尝试添加 ICE candidate，WebRTCManager 会处理缓存
        await webrtcManager.addIceCandidate(fromId, candidate);
      } catch (error) {
        // ICE candidate 错误通常不是致命的，只记录日志
        console.warn("[Main] Error adding ICE candidate:", error);
      }
    };

    // Chat message received
    socketClient.onChatMessageReceived = (message) => {
      chatManager.receiveMessage(message);
    };

    // Screen share events
    socketClient.onScreenShareStarted = (data) => {
      console.log(
        "[Main] Screen share started by:",
        data.sharerName,
        "sharerId:",
        data.sharerId,
      );
      appState.currentScreenSharerId = data.sharerId;
      UIController.updateScreenShareIndicator(data.sharerId, true);

      // 如果不是自己开始的共享，显示通知
      if (data.sharerId !== appState.currentUserId) {
        UIController.showNotification(
          `${data.sharerName} 开始了屏幕共享`,
          "info",
        );
      }
    };

    socketClient.onScreenShareStopped = (data) => {
      console.log(
        "[Main] Screen share stopped by:",
        data.sharerName,
        "sharerId:",
        data.sharerId,
      );
      appState.currentScreenSharerId = null;
      UIController.updateScreenShareIndicator(data.sharerId, false);

      if (data.sharerId !== appState.currentUserId) {
        UIController.showNotification(
          `${data.sharerName} 停止了屏幕共享`,
          "info",
        );
      }
    };

    socketClient.onScreenShareError = (error) => {
      console.log("[Main] Screen share error:", error);
      if (error.currentSharerName) {
        UIController.showNotification(
          `${error.currentSharerName} 正在共享屏幕，请等待其结束后再试`,
          "error",
        );
      } else {
        UIController.showNotification(
          error.message || "无法开始屏幕共享",
          "error",
        );
      }
    };

    // Error handling
    socketClient.onError = (error) => {
      handleSocketError(error);
    };
  }

  /**
   * Set up WebRTC event handlers
   */
  function setupWebRTCEvents() {
    // Remote stream received
    webrtcManager.onRemoteStream = (peerId, stream) => {
      console.log("[Main] Remote stream received from " + peerId);
      console.log("[Main] Stream id:", stream.id);
      console.log(
        "[Main] Stream tracks:",
        stream
          .getTracks()
          .map(
            (t) => t.kind + ":" + t.enabled + ":" + t.readyState + ":" + t.id,
          ),
      );

      const participant = appState.participants.get(peerId);
      const userName = participant ? participant.name : "参与者";
      UIController.addVideoElement(peerId, stream, false, userName);

      // 如果这是屏幕共享者的流，更新屏幕共享指示器
      if (peerId === appState.currentScreenSharerId) {
        UIController.updateScreenShareIndicator(peerId, true);
      }
    };

    // Connection state changed
    webrtcManager.onConnectionStateChange = (peerId, state) => {
      console.log(`[Main] Peer ${peerId} connection state: ${state}`);

      // 只在连接真正失败时尝试重连，disconnected 可能是临时状态
      if (state === "failed") {
        // Attempt to reconnect
        handlePeerConnectionFailure(peerId);
      }
    };

    // ICE candidate generated
    webrtcManager.onIceCandidate = (peerId, candidate) => {
      socketClient.sendIceCandidate(peerId, candidate);
    };

    // Negotiation needed (for renegotiation when adding tracks)
    webrtcManager.onNegotiationNeeded = async (peerId) => {
      console.log(`[Main] Negotiation needed for peer ${peerId}`);

      if (suppressNegotiationNeeded.has(peerId)) {
        console.log(`[Main] Negotiation suppressed for peer ${peerId}`);
        return;
      }

      // 检查连接状态，只有在 stable 状态下才发起 offer
      const peerConnection = webrtcManager.peerConnections.get(peerId);
      if (!peerConnection) {
        console.warn(
          `[Main] No peer connection for ${peerId}, skipping negotiation`,
        );
        return;
      }

      if (peerConnection.signalingState !== "stable") {
        console.log(
          `[Main] Skipping negotiation for ${peerId}, state: ${peerConnection.signalingState}`,
        );
        return;
      }

      try {
        const offer = await webrtcManager.createOffer(peerId);
        console.log(`[Main] Sending renegotiation offer to ${peerId}`);
        socketClient.sendOffer(peerId, offer);
      } catch (error) {
        console.error("[Main] Error during renegotiation:", error);
      }
    };
  }

  /**
   * Set up Chat event handlers
   */
  function setupChatEvents() {
    // Message received (for UI update)
    chatManager.onMessageReceived = (message) => {
      UIController.addChatMessage(message);
    };

    // Message sent (for socket transmission)
    chatManager.onSendMessage = (message) => {
      socketClient.sendChatMessage(message.content);
    };
  }

  /**
   * Set up UI event handlers
   */
  function setupUIEvents() {
    const elements = UIController.getElements();

    // Join room form submission
    if (elements.joinRoomForm) {
      elements.joinRoomForm.addEventListener("submit", handleJoinRoom);
    }

    // Mute button
    if (elements.btnMute) {
      elements.btnMute.addEventListener("click", handleToggleMute);
    }

    // Video toggle button
    if (elements.btnVideo) {
      elements.btnVideo.addEventListener("click", handleToggleVideo);
    }

    // Screen share button
    if (elements.btnScreenShare) {
      elements.btnScreenShare.addEventListener(
        "click",
        handleToggleScreenShare,
      );
    }

    // Leave room button
    if (elements.btnLeave) {
      elements.btnLeave.addEventListener("click", handleLeaveRoom);
    }

    // Chat form submission
    if (elements.chatForm) {
      elements.chatForm.addEventListener("submit", handleSendMessage);
    }

    // Refresh rooms button
    const btnRefreshRooms = document.getElementById("btn-refresh-rooms");
    if (btnRefreshRooms) {
      btnRefreshRooms.addEventListener("click", loadRoomsList);
    }

    // 初始加载房间列表
    loadRoomsList();
  }

  /**
   * Load and display rooms list
   */
  async function loadRoomsList() {
    const roomsList = document.getElementById("rooms-list");
    if (!roomsList) return;

    roomsList.innerHTML = '<div class="rooms-loading">加载中...</div>';

    try {
      const response = await fetch("/api/rooms");
      const data = await response.json();

      if (data.rooms && data.rooms.length > 0) {
        roomsList.innerHTML = "";

        data.rooms.forEach((room) => {
          const roomItem = document.createElement("div");
          roomItem.className = "room-item";
          roomItem.onclick = () => selectRoom(room.id);

          const createdTime = new Date(room.createdAt).toLocaleTimeString(
            "zh-CN",
            {
              hour: "2-digit",
              minute: "2-digit",
            },
          );

          const statusClass = room.isEmpty ? "empty" : "active";
          const statusText = room.isEmpty
            ? "空闲"
            : `${room.participantCount} 人`;

          roomItem.innerHTML = `
            <div class="room-item-info">
              <span class="room-item-id">${room.id}</span>
              <span class="room-item-meta">创建于 ${createdTime}</span>
            </div>
            <div class="room-item-status ${statusClass}">
              <span class="status-dot"></span>
              <span>${statusText}</span>
            </div>
          `;

          roomsList.appendChild(roomItem);
        });
      } else {
        roomsList.innerHTML =
          '<div class="rooms-empty">暂无可用房间，创建一个新房间吧！</div>';
      }
    } catch (error) {
      console.error("Failed to load rooms:", error);
      roomsList.innerHTML =
        '<div class="rooms-empty">加载失败，请刷新重试</div>';
    }
  }

  /**
   * Select a room from the list
   * @param {string} roomId
   */
  function selectRoom(roomId) {
    const roomIdInput = document.getElementById("room-id");
    if (roomIdInput) {
      roomIdInput.value = roomId;
      // 聚焦到昵称输入框
      const userNameInput = document.getElementById("user-name");
      if (userNameInput) {
        userNameInput.focus();
      }
    }
  }

  /**
   * Handle join room form submission
   * @param {Event} event
   */
  async function handleJoinRoom(event) {
    event.preventDefault();

    const formData = UIController.getJoinFormData();

    if (!formData.userName) {
      UIController.showNotification("请输入您的昵称", "error");
      return;
    }

    appState.currentUserName = formData.userName;
    const roomId = formData.roomId || generateRoomId();

    // 默认不开启摄像头和麦克风，直接加入房间
    // 用户可以手动点击按钮开启
    appState.isAudioMuted = true;
    appState.isVideoOff = true;

    // 更新按钮状态显示
    UIController.updateMuteButton(true);
    UIController.updateVideoButton(true);

    // Join room via socket
    socketClient.joinRoom(roomId, formData.userName);
  }

  /**
   * Handle mute toggle
   */
  async function handleToggleMute() {
    // 如果还没有初始化媒体流，先初始化
    if (!webrtcManager.localStream) {
      try {
        UIController.showNotification("正在获取麦克风权限...", "info");
        await webrtcManager.initLocalStream();
        UIController.addVideoElement(
          "local",
          webrtcManager.localStream,
          true,
          appState.currentUserName,
        );

        // 初始化后默认关闭视频（因为用户只想开麦克风）
        webrtcManager.toggleVideo(false);

        // 开启音频
        appState.isAudioMuted = false;
        webrtcManager.toggleAudio(true);
        UIController.updateMuteButton(false);
        UIController.showNotification("麦克风已开启", "success");

        // 为现有参与者创建连接
        await createConnectionsForExistingParticipants();
        return;
      } catch (error) {
        handleMediaError(error);
        return;
      }
    }

    appState.isAudioMuted = !appState.isAudioMuted;
    webrtcManager.toggleAudio(!appState.isAudioMuted);
    UIController.updateMuteButton(appState.isAudioMuted);
    UIController.showNotification(
      appState.isAudioMuted ? "麦克风已关闭" : "麦克风已开启",
      "info",
    );
  }

  /**
   * Handle video toggle
   */
  async function handleToggleVideo() {
    // 如果还没有初始化媒体流，先初始化
    if (!webrtcManager.localStream) {
      try {
        UIController.showNotification("正在获取摄像头权限...", "info");
        await webrtcManager.initLocalStream();
        UIController.addVideoElement(
          "local",
          webrtcManager.localStream,
          true,
          appState.currentUserName,
        );

        // 初始化后默认关闭音频（因为用户只想开视频）
        webrtcManager.toggleAudio(false);

        // 开启视频
        appState.isVideoOff = false;
        webrtcManager.toggleVideo(true);
        UIController.updateVideoButton(false);
        UIController.showNotification("摄像头已开启", "success");

        // 为现有参与者创建连接
        await createConnectionsForExistingParticipants();
        return;
      } catch (error) {
        handleMediaError(error);
        return;
      }
    }

    appState.isVideoOff = !appState.isVideoOff;
    webrtcManager.toggleVideo(!appState.isVideoOff);
    UIController.updateVideoButton(appState.isVideoOff);
    UIController.showNotification(
      appState.isVideoOff ? "摄像头已关闭" : "摄像头已开启",
      "info",
    );
  }

  /**
   * Create connections for existing participants
   */
  async function createConnectionsForExistingParticipants() {
    const otherParticipants = Array.from(appState.participants.values()).filter(
      (p) => p.id !== appState.currentUserId,
    );

    for (const participant of otherParticipants) {
      if (!webrtcManager.peerConnections.has(participant.id)) {
        await createPeerConnectionAndOffer(participant.id);
      }
    }
  }

  /**
   * Handle screen share toggle
   */
  async function handleToggleScreenShare() {
    if (appState.isScreenSharing) {
      // Stop screen sharing
      console.log("[Main] Stopping screen share");
      await handleScreenShareEnded();
    } else {
      // 检查是否有其他人正在共享
      if (
        appState.currentScreenSharerId &&
        appState.currentScreenSharerId !== appState.currentUserId
      ) {
        const sharer = appState.participants.get(
          appState.currentScreenSharerId,
        );
        const sharerName = sharer ? sharer.name : "其他用户";
        UIController.showNotification(
          `${sharerName} 正在共享屏幕，请等待其结束后再试`,
          "error",
        );
        return;
      }

      // Start screen sharing
      try {
        console.log("[Main] Starting screen share");

        // 应用当前设置
        webrtcManager.setScreenShareSettings(appState.screenShareSettings);

        await webrtcManager.startScreenShare();
        appState.isScreenSharing = true;
        UIController.updateScreenShareButton(true);

        // 通知服务器开始共享
        socketClient.startScreenShare();

        // 添加或更新本地视频显示
        UIController.addVideoElement(
          "local",
          webrtcManager.screenStream,
          true,
          appState.currentUserName,
        );

        // 在添加视频元素后更新屏幕共享指示器（取消镜像）
        UIController.updateScreenShareIndicator("local", true);

        UIController.showNotification("屏幕共享已开始", "success");

        // Update existing peer connections to send screen tracks without tearing down.
        const otherParticipants = Array.from(
          appState.participants.values(),
        ).filter((p) => p.id !== appState.currentUserId);

        for (const participant of otherParticipants) {
          if (!webrtcManager.peerConnections.has(participant.id)) {
            await createPeerConnectionAndOffer(participant.id);
            continue;
          }

          suppressNegotiationNeeded.add(participant.id);
          try {
            const status = await webrtcManager.addScreenShareToPeer(
              participant.id,
            );

            if (status.needsIceRestart) {
              const peerConnection = webrtcManager.peerConnections.get(
                participant.id,
              );
              if (
                peerConnection &&
                peerConnection.signalingState === "stable"
              ) {
                const offer = await webrtcManager.createOffer(
                  participant.id,
                  true,
                );
                socketClient.sendOffer(participant.id, offer);
              }
            }
          } catch (error) {
            console.warn(
              "[Main] Failed to update connection for screen share:",
              participant.id,
              error,
            );
            webrtcManager.closePeerConnection(participant.id);
            await createPeerConnectionAndOffer(participant.id);
          } finally {
            suppressNegotiationNeeded.delete(participant.id);
          }
        }

        // Handle screen share stop from browser UI
        if (webrtcManager.screenStream) {
          webrtcManager.screenStream.getVideoTracks()[0].onended = () => {
            console.log("[Main] Screen share ended from browser UI");
            handleScreenShareEnded();
          };
        }
      } catch (error) {
        handleScreenShareError(error);
      }
    }
  }

  /**
   * Handle screen share ended (from browser UI or programmatically)
   */
  async function handleScreenShareEnded() {
    appState.isScreenSharing = false;
    UIController.updateScreenShareButton(false);
    UIController.updateScreenShareIndicator("local", false);
    webrtcManager.stopScreenShare();

    // 通知服务器停止共享
    socketClient.stopScreenShare();

    // 如果有原始视频流，恢复显示
    if (
      webrtcManager.localStream &&
      webrtcManager.localStream.getVideoTracks().length > 0
    ) {
      UIController.addVideoElement(
        "local",
        webrtcManager.localStream,
        true,
        appState.currentUserName,
      );
    } else {
      UIController.removeVideoElement("local");
    }

    UIController.showNotification("屏幕共享已停止", "info");

    // Keep peer connections; tracks are restored via replaceTrack.
  }

  /**
   * Update screen share settings
   * @param {Object} settings - New settings
   */
  function updateScreenShareSettings(settings) {
    // WebRTCManager persists these settings to localStorage; keep appState in sync.
    if (webrtcManager) {
      webrtcManager.setScreenShareSettings(settings);
      appState.screenShareSettings = webrtcManager.getScreenShareSettings();
    } else {
      if (settings.resolution) {
        appState.screenShareSettings.resolution = settings.resolution;
      }
      if (settings.frameRate) {
        appState.screenShareSettings.frameRate = settings.frameRate;
      }
      if (Object.prototype.hasOwnProperty.call(settings, "maxBitrateKbps")) {
        const value = settings.maxBitrateKbps;
        if (
          value === null ||
          value === "auto" ||
          typeof value === "undefined"
        ) {
          appState.screenShareSettings.maxBitrateKbps = null;
        } else {
          const parsed =
            typeof value === "string" ? parseInt(value, 10) : value;
          appState.screenShareSettings.maxBitrateKbps =
            Number.isFinite(parsed) && parsed > 0 ? parsed : null;
        }
      }
      if (typeof settings.audio === "boolean") {
        appState.screenShareSettings.audio = settings.audio;
      }
    }
    console.log(
      "[Main] Screen share settings updated:",
      appState.screenShareSettings,
    );
  }

  // 暴露设置函数到全局
  window.updateScreenShareSettings = updateScreenShareSettings;
  window.getScreenShareSettings = () =>
    webrtcManager
      ? webrtcManager.getScreenShareSettings()
      : { ...appState.screenShareSettings };

  /**
   * Handle leave room
   */
  function handleLeaveRoom() {
    // Leave room via socket
    socketClient.leaveRoom();

    // Clean up WebRTC
    webrtcManager.cleanup();

    // Clear chat
    chatManager.clear();
    UIController.clearChatMessages();

    // Reset state
    appState.currentUserId = null;
    appState.currentRoomId = null;
    appState.participants.clear();
    appState.isAudioMuted = true;
    appState.isVideoOff = true;
    appState.isScreenSharing = false;
    appState.currentScreenSharerId = null;

    // Reset UI - 默认显示为关闭状态
    UIController.updateMuteButton(true);
    UIController.updateVideoButton(true);
    UIController.updateScreenShareButton(false);
    UIController.hideRoomInfo();
    UIController.showJoinForm();
    UIController.showNotification("已离开房间", "info");

    // 清除 URL 中的房间号
    clearRoomIdFromUrl();

    // 刷新房间列表
    loadRoomsList();
  }

  /**
   * Handle send chat message
   * @param {Event} event
   */
  function handleSendMessage(event) {
    event.preventDefault();

    const content = UIController.getChatInput();
    const message = chatManager.sendMessage(content);

    if (message) {
      UIController.clearChatInput();
    }
  }

  /**
   * Create peer connection and send offer to a peer
   * @param {string} peerId
   */
  async function createPeerConnectionAndOffer(peerId) {
    suppressNegotiationNeeded.add(peerId);
    try {
      console.log("[Main] Creating peer connection for", peerId);
      console.log(
        "[Main] Active stream:",
        webrtcManager
          .getActiveStream()
          ?.getTracks()
          .map((t) => t.kind),
      );
      webrtcManager.createPeerConnection(peerId);
      const offer = await webrtcManager.createOffer(peerId);
      console.log("[Main] Sending offer to", peerId);
      socketClient.sendOffer(peerId, offer);
    } catch (error) {
      console.error("Error creating peer connection:", error);
      handleWebRTCError(error, "connection");
    } finally {
      suppressNegotiationNeeded.delete(peerId);
    }
  }

  /**
   * Handle peer connection failure
   * @param {string} peerId
   */
  async function handlePeerConnectionFailure(peerId) {
    const participant = appState.participants.get(peerId);
    const name = participant ? participant.name : "参与者";

    UIController.showNotification(
      `与 ${name} 的连接中断，正在尝试重新连接...`,
      "info",
    );

    // Close existing connection
    webrtcManager.closePeerConnection(peerId);

    // Attempt to reconnect
    try {
      await createPeerConnectionAndOffer(peerId);
    } catch (error) {
      UIController.showNotification(`无法重新连接到 ${name}`, "error");
    }
  }

  /**
   * Generate a random room ID
   * @returns {string}
   */
  function generateRoomId() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
  }

  // ============================================
  // Error Handling Functions
  // ============================================

  /**
   * Handle media permission errors
   * @param {Error} error
   */
  function handleMediaError(error) {
    console.error("Media error:", error);

    let message = "无法访问摄像头或麦克风";
    let allowTextOnly = false;

    if (
      error.name === "NotAllowedError" ||
      error.name === "PermissionDeniedError"
    ) {
      message = "摄像头或麦克风权限被拒绝。请在浏览器设置中允许访问。";
      allowTextOnly = true;
    } else if (
      error.name === "NotFoundError" ||
      error.name === "DevicesNotFoundError"
    ) {
      message = "未找到摄像头或麦克风设备。请检查设备连接。";
      allowTextOnly = true;
    } else if (
      error.name === "NotReadableError" ||
      error.name === "TrackStartError"
    ) {
      message = "摄像头或麦克风被其他应用占用。请关闭其他应用后重试。";
    } else if (error.name === "OverconstrainedError") {
      message = "摄像头不支持请求的分辨率。正在尝试使用默认设置...";
    } else if (error.name === "TypeError") {
      message = "浏览器不支持媒体设备访问。请使用现代浏览器。";
    }

    UIController.showNotification(message, "error");

    // Allow text-only participation if media access is denied
    if (allowTextOnly) {
      UIController.showNotification("您可以继续使用文字聊天功能", "info");
      // Join room without media
      const formData = UIController.getJoinFormData();
      const roomId = formData.roomId || generateRoomId();
      socketClient.joinRoom(roomId, appState.currentUserName);
    }
  }

  /**
   * Handle screen share errors
   * @param {Error} error
   */
  function handleScreenShareError(error) {
    console.error("Screen share error:", error);

    let message = "无法开始屏幕共享";

    if (
      error.name === "NotAllowedError" ||
      error.name === "PermissionDeniedError"
    ) {
      if (
        String(error.message || "")
          .toLowerCase()
          .includes("secure")
      ) {
        message = "屏幕共享需要 HTTPS 或 localhost 访问";
      } else {
        message = "屏幕共享权限被拒绝";
      }
    } else if (error.name === "NotFoundError") {
      message = "未找到可共享的屏幕或窗口";
    } else if (error.name === "NotSupportedError") {
      message = "您的浏览器不支持屏幕共享功能";
    } else if (error.name === "SecurityError") {
      message = "屏幕共享需要 HTTPS 或 localhost 访问";
    } else if (error.name === "AbortError") {
      // User cancelled - no need to show error
      return;
    }

    UIController.showNotification(message, "error");
  }

  /**
   * Handle WebRTC connection errors
   * @param {Error} error
   * @param {string} context
   */
  function handleWebRTCError(error, context) {
    console.error(`WebRTC error (${context}):`, error);

    let message = "视频连接出现问题";

    if (context === "offer") {
      message = "无法建立视频连接，请刷新页面重试";
    } else if (context === "answer") {
      message = "视频连接响应失败";
    } else if (context === "connection") {
      message = "视频连接建立失败";
    }

    UIController.showNotification(message, "error");
  }

  /**
   * Handle socket connection errors
   * @param {Object} error
   */
  function handleSocketError(error) {
    console.error("Socket error:", error);

    let message = "服务器连接出现问题";

    if (error.code === "MAX_RECONNECT_ATTEMPTS") {
      message = "无法连接到服务器。请检查网络连接后点击重试。";
      // Show retry option
      showRetryOption();
    } else if (error.message) {
      message = error.message;
    }

    UIController.showNotification(message, "error");
  }

  /**
   * Handle initial connection error
   * @param {Error} error
   */
  function handleConnectionError(error) {
    console.error("Connection error:", error);
    UIController.updateConnectionStatus("disconnected");
    UIController.showNotification("无法连接到服务器，请检查网络连接", "error");
    showRetryOption();
  }

  /**
   * Show retry connection option
   */
  function showRetryOption() {
    // Create retry button in notification
    const notification = document.createElement("div");
    notification.className = "notification error retry-notification";
    notification.innerHTML = `
      <span>连接失败</span>
      <button class="btn-retry" onclick="window.retryConnection()">重试</button>
    `;

    const container = document.getElementById("notification-container");
    if (container) {
      container.appendChild(notification);
    }
  }

  /**
   * Retry connection to server
   */
  async function retryConnection() {
    // Remove retry notification
    const retryNotification = document.querySelector(".retry-notification");
    if (retryNotification) {
      retryNotification.remove();
    }

    try {
      UIController.updateConnectionStatus("connecting");
      UIController.showNotification("正在重新连接...", "info");
      await socketClient.connect();
      UIController.updateConnectionStatus("connected");
      UIController.showNotification("已连接到服务器", "success");
    } catch (error) {
      handleConnectionError(error);
    }
  }

  // Expose retry function globally
  window.retryConnection = retryConnection;

  // Initialize application when DOM is ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Clean up on page unload
  window.addEventListener("beforeunload", () => {
    if (webrtcManager) {
      webrtcManager.cleanup();
    }
    if (socketClient) {
      socketClient.disconnect();
    }
  });
})();
