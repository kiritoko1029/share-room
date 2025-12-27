/**
 * WebRTC Manager Module
 * Manages WebRTC connections and media streams for video chat
 */

const defaultMediaConstraints = {
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30 },
  },
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
};

const screenShareConstraints = {
  video: {
    cursor: "always",
    displaySurface: "monitor",
  },
  audio: false,
};

// 默认屏幕共享设置
const defaultScreenShareSettings = {
  maxBitrateKbps: null, // null = auto; number = max video bitrate in kbps
  resolution: "1080p", // '720p', '1080p', '1440p', '4k', 'auto'
  frameRate: 30, // 5, 15, 30, 60
  audio: true, // 是否共享系统音频
};

// localStorage key for screen share settings
const SCREEN_SHARE_SETTINGS_KEY = "screenShareSettings";

// 分辨率映射
const resolutionMap = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  "1440p": { width: 2560, height: 1440 },
  "4k": { width: 3840, height: 2160 },
  auto: null, // 不限制分辨率
};

const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
  iceCandidatePoolSize: 10,
};

class WebRTCManager {
  constructor() {
    this.localStream = null;
    this.screenStream = null;
    this.peerConnections = new Map();
    this.originalVideoTrack = null;
    this.originalAudioTrack = null;
    this.screenShareSettings = this._loadScreenShareSettings();
    this.pendingIceCandidates = new Map(); // 缓存早到的 ICE candidates
    this.makingOffer = new Map(); // 跟踪是否正在创建 offer
    this.ignoreOffer = new Map(); // 跟踪是否应该忽略 offer
    this.localUserId = null; // 本地用户 ID，用于 Perfect Negotiation

    // Event callbacks
    this.onRemoteStream = null;
    this.onConnectionStateChange = null;
    this.onIceCandidate = null;
    this.onNegotiationNeeded = null;
  }

  _normalizeMaxBitrateKbps(value) {
    if (value === null || typeof value === "undefined" || value === "auto") {
      return null;
    }

    const parsed = typeof value === "string" ? parseInt(value, 10) : value;
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return null;
    }

    return parsed;
  }

  async _applyVideoSenderMaxBitrate(
    sender,
    maxBitrateKbps,
    peerId = "unknown",
  ) {
    try {
      if (!sender || !sender.track || sender.track.kind !== "video") {
        return false;
      }

      if (
        typeof sender.getParameters !== "function" ||
        typeof sender.setParameters !== "function"
      ) {
        return false;
      }

      const normalizedKbps = this._normalizeMaxBitrateKbps(maxBitrateKbps);
      const maxBitrateBps =
        typeof normalizedKbps === "number" && normalizedKbps > 0
          ? Math.round(normalizedKbps * 1000)
          : null;

      const params = sender.getParameters();
      if (!params) {
        return false;
      }

      if (!Array.isArray(params.encodings) || params.encodings.length === 0) {
        params.encodings = [{}];
      }

      params.encodings.forEach((encoding) => {
        if (!encoding || typeof encoding !== "object") return;
        if (maxBitrateBps) {
          encoding.maxBitrate = maxBitrateBps;
        } else {
          delete encoding.maxBitrate;
        }
      });

      await sender.setParameters(params);
      console.log(
        `[WebRTC] Applied screen share maxBitrate for ${peerId}:`,
        maxBitrateBps ? `${maxBitrateBps} bps` : "auto",
      );
      return true;
    } catch (e) {
      console.warn("[WebRTC] Failed to apply screen share maxBitrate:", e);
      return false;
    }
  }

  async _applyScreenShareBitrateToAllPeers() {
    try {
      if (!this.screenStream || !this.screenStream.active) return;
      const screenVideoTrack = this.screenStream.getVideoTracks()[0];
      if (!screenVideoTrack) return;

      const tasks = [];
      const maxBitrateKbps = this.screenShareSettings.maxBitrateKbps;

      this.peerConnections.forEach((peerConnection, peerId) => {
        peerConnection.getSenders().forEach((sender) => {
          if (!sender.track || sender.track.kind !== "video") return;
          if (sender.track.id !== screenVideoTrack.id) return;
          tasks.push(
            this._applyVideoSenderMaxBitrate(sender, maxBitrateKbps, peerId),
          );
        });
      });

      await Promise.all(tasks);
    } catch (e) {
      console.warn(
        "[WebRTC] Failed to apply screen share maxBitrate to peers:",
        e,
      );
    }
  }

  /**
   * Load screen share settings from localStorage
   * @returns {Object} Screen share settings
   */
  _loadScreenShareSettings() {
    try {
      const saved = localStorage.getItem(SCREEN_SHARE_SETTINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        console.log(
          "[WebRTC] Loaded screen share settings from localStorage:",
          parsed,
        );
        const merged = { ...defaultScreenShareSettings, ...parsed };
        merged.maxBitrateKbps = this._normalizeMaxBitrateKbps(
          merged.maxBitrateKbps,
        );
        return merged;
      }
    } catch (e) {
      console.warn("[WebRTC] Failed to load screen share settings:", e);
    }
    return { ...defaultScreenShareSettings };
  }

  /**
   * Save screen share settings to localStorage
   */
  _saveScreenShareSettings() {
    try {
      localStorage.setItem(
        SCREEN_SHARE_SETTINGS_KEY,
        JSON.stringify(this.screenShareSettings),
      );
      console.log("[WebRTC] Saved screen share settings to localStorage");
    } catch (e) {
      console.warn("[WebRTC] Failed to save screen share settings:", e);
    }
  }

  /**
   * Set local user ID for Perfect Negotiation
   * @param {string} userId - Local user ID
   */
  setLocalUserId(userId) {
    this.localUserId = userId;
    console.log(`[WebRTC] Local user ID set to: ${userId}`);
  }

  /**
   * Determine if we are "polite" in Perfect Negotiation
   * The peer with the smaller ID is polite
   * @param {string} peerId - Remote peer ID
   * @returns {boolean} Whether we are polite
   */
  _isPolite(peerId) {
    if (!this.localUserId) return true; // Default to polite if no ID set
    return this.localUserId < peerId;
  }

  /**
   * Set screen share settings
   * @param {Object} settings - Screen share settings
   * @param {string} settings.resolution - Resolution ('720p', '1080p', '1440p', '4k', 'auto')
   * @param {number} settings.frameRate - Frame rate (5, 15, 30, 60)
   * @param {boolean} settings.audio - Whether to share system audio
   * @param {number|null} settings.maxBitrateKbps - Max video bitrate (kbps) or null/'auto' for automatic
   */
  setScreenShareSettings(settings) {
    if (settings.resolution) {
      this.screenShareSettings.resolution = settings.resolution;
    }
    if (settings.frameRate) {
      this.screenShareSettings.frameRate = settings.frameRate;
    }
    if (typeof settings.audio === "boolean") {
      this.screenShareSettings.audio = settings.audio;
    }
    if (Object.prototype.hasOwnProperty.call(settings, "maxBitrateKbps")) {
      this.screenShareSettings.maxBitrateKbps = this._normalizeMaxBitrateKbps(
        settings.maxBitrateKbps,
      );
    }
    console.log(
      "[WebRTC] Screen share settings updated:",
      this.screenShareSettings,
    );

    // 保存到 localStorage
    this._saveScreenShareSettings();

    if (this.screenStream && this.screenStream.active) {
      this._applyScreenShareBitrateToAllPeers();
    }
  }

  /**
   * Get current screen share settings
   * @returns {Object} Current settings
   */
  getScreenShareSettings() {
    return { ...this.screenShareSettings };
  }

  /**
   * Build screen share constraints based on current settings
   * @returns {Object} MediaStreamConstraints for getDisplayMedia
   */
  _buildScreenShareConstraints() {
    const constraints = {
      video: {
        cursor: "always",
      },
      audio: this.screenShareSettings.audio,
    };

    const resolution = resolutionMap[this.screenShareSettings.resolution];
    if (resolution) {
      // 使用 ideal + max 来更强地约束分辨率
      constraints.video.width = {
        ideal: resolution.width,
        max: resolution.width,
      };
      constraints.video.height = {
        ideal: resolution.height,
        max: resolution.height,
      };
    }

    // 使用 ideal + max + min 来更强地约束帧率
    const frameRate = this.screenShareSettings.frameRate;
    constraints.video.frameRate = {
      ideal: frameRate,
      max: frameRate,
    };

    console.log(
      "[WebRTC] Screen share constraints:",
      JSON.stringify(constraints, null, 2),
    );
    return constraints;
  }

  /**
   * Initialize local media stream (camera and microphone)
   * @returns {Promise<MediaStream>} The local media stream
   */
  async initLocalStream() {
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia(
        defaultMediaConstraints,
      );
      return this.localStream;
    } catch (error) {
      console.error("Failed to get local media stream:", error);
      throw error;
    }
  }

  /**
   * Create a new RTCPeerConnection for a peer
   * @param {string} peerId - The ID of the remote peer
   * @param {boolean} addTracks - Whether to add local tracks to the connection
   * @returns {RTCPeerConnection} The created peer connection
   */
  createPeerConnection(peerId, addTracks = true) {
    // 如果已存在连接，先关闭旧连接
    if (this.peerConnections.has(peerId)) {
      const existingConnection = this.peerConnections.get(peerId);
      const state = existingConnection.connectionState;

      // 如果连接状态良好，直接返回
      if (state === "connected" || state === "connecting") {
        console.log(
          `[WebRTC] Reusing existing connection for ${peerId}, state: ${state}`,
        );
        return existingConnection;
      }

      // 否则关闭旧连接
      console.log(
        `[WebRTC] Closing stale connection for ${peerId}, state: ${state}`,
      );
      existingConnection.close();
      this.peerConnections.delete(peerId);
    }

    console.log(
      `[WebRTC] Creating new peer connection for ${peerId}, addTracks: ${addTracks}`,
    );
    const peerConnection = new RTCPeerConnection(rtcConfig);
    this.peerConnections.set(peerId, peerConnection);

    // 添加当前活动的流（优先屏幕共享，其次本地流）
    if (addTracks) {
      const activeStream = this.getActiveStream();
      if (activeStream) {
        const tracks = activeStream.getTracks();
        console.log(
          `[WebRTC] Adding ${tracks.length} tracks to peer ${peerId}:`,
          tracks.map((t) => t.kind),
        );
        tracks.forEach((track) => {
          console.log(
            `[WebRTC] Adding track: ${track.kind}, enabled: ${track.enabled}, readyState: ${track.readyState}`,
          );
          const sender = peerConnection.addTrack(track, activeStream);
          if (
            sender &&
            track.kind === "video" &&
            this.screenStream &&
            this.screenStream.active &&
            activeStream === this.screenStream
          ) {
            this._applyVideoSenderMaxBitrate(
              sender,
              this.screenShareSettings.maxBitrateKbps,
              peerId,
            );
          }
        });
      } else {
        console.log(`[WebRTC] No active stream to add for peer ${peerId}`);
      }
    }

    // Handle incoming remote tracks
    peerConnection.ontrack = (event) => {
      console.log(`[WebRTC] ontrack event from peer ${peerId}`);
      console.log(
        `[WebRTC] Track kind: ${event.track.kind}, enabled: ${event.track.enabled}, readyState: ${event.track.readyState}, muted: ${event.track.muted}`,
      );

      if (event.streams && event.streams[0]) {
        const stream = event.streams[0];
        console.log(
          "[WebRTC] Remote stream from " + peerId + ", id: " + stream.id,
        );
        console.log(
          "[WebRTC] Stream tracks:",
          stream
            .getTracks()
            .map(
              (t) =>
                t.kind + ":" + t.enabled + ":" + t.readyState + ":" + t.muted,
            ),
        );

        // 确保轨道是启用的
        event.track.enabled = true;

        if (this.onRemoteStream) {
          this.onRemoteStream(peerId, stream);
        }
      } else {
        // 如果没有关联的流，创建一个新流
        console.log(
          `[WebRTC] No stream associated with track, creating new stream for ${peerId}`,
        );
        event.track.enabled = true;
        const newStream = new MediaStream([event.track]);
        if (this.onRemoteStream) {
          this.onRemoteStream(peerId, newStream);
        }
      }

      // 监听轨道的 unmute 事件（当轨道开始接收数据时触发）
      event.track.onunmute = () => {
        console.log(
          `[WebRTC] Track unmuted for ${peerId}: ${event.track.kind}`,
        );
        // 当轨道 unmute 时，重新通知 UI 更新
        if (event.streams && event.streams[0] && this.onRemoteStream) {
          this.onRemoteStream(peerId, event.streams[0]);
        }
      };
    };

    // Handle ICE candidates
    peerConnection.onicecandidate = (event) => {
      if (event.candidate && this.onIceCandidate) {
        this.onIceCandidate(peerId, event.candidate);
      }
    };

    // Handle ICE connection state changes
    peerConnection.oniceconnectionstatechange = () => {
      console.log(
        `[WebRTC] ICE connection state for ${peerId}: ${peerConnection.iceConnectionState}`,
      );

      // 如果 ICE 连接失败，尝试重启 ICE
      if (peerConnection.iceConnectionState === "failed") {
        console.log(
          `[WebRTC] ICE connection failed for ${peerId}, attempting restart`,
        );
        peerConnection.restartIce();
      }

      // 如果 ICE 连接成功，记录日志
      if (
        peerConnection.iceConnectionState === "connected" ||
        peerConnection.iceConnectionState === "completed"
      ) {
        console.log(`[WebRTC] ICE connection established for ${peerId}`);
      }
    };

    // Handle ICE gathering state changes
    peerConnection.onicegatheringstatechange = () => {
      console.log(
        `[WebRTC] ICE gathering state for ${peerId}: ${peerConnection.iceGatheringState}`,
      );
    };

    // Handle connection state changes
    peerConnection.onconnectionstatechange = () => {
      console.log(
        `[WebRTC] Connection state for ${peerId}: ${peerConnection.connectionState}`,
      );
      if (this.onConnectionStateChange) {
        this.onConnectionStateChange(peerId, peerConnection.connectionState);
      }
    };

    // Handle negotiation needed (for renegotiation)
    peerConnection.onnegotiationneeded = () => {
      console.log(`[WebRTC] Negotiation needed for ${peerId}`);
      if (this.onNegotiationNeeded) {
        this.onNegotiationNeeded(peerId);
      }
    };

    return peerConnection;
  }

  /**
   * Get current active stream (screen share or local)
   * @returns {MediaStream|null}
   */
  getActiveStream() {
    if (this.screenStream && this.screenStream.active) {
      return this.screenStream;
    }
    return this.localStream;
  }

  /**
   * Create an offer for a peer connection
   * @param {string} peerId - The ID of the remote peer
   * @param {boolean} iceRestart - Whether to restart ICE
   * @returns {Promise<RTCSessionDescriptionInit>} The created offer
   */
  async createOffer(peerId, iceRestart = false) {
    const peerConnection = this.peerConnections.get(peerId);
    if (!peerConnection) {
      throw new Error(`No peer connection found for ${peerId}`);
    }

    const offerOptions = {};
    if (iceRestart) {
      offerOptions.iceRestart = true;
      console.log(`[WebRTC] Creating offer with ICE restart for ${peerId}`);
    }

    try {
      this.makingOffer.set(peerId, true);
      const offer = await peerConnection.createOffer(offerOptions);
      await peerConnection.setLocalDescription(offer);
      return offer;
    } finally {
      this.makingOffer.set(peerId, false);
    }
  }

  /**
   * Handle an incoming offer and create an answer (Perfect Negotiation)
   * @param {string} peerId - The ID of the remote peer
   * @param {RTCSessionDescriptionInit} sdp - The received offer SDP
   * @returns {Promise<RTCSessionDescriptionInit|null>} The created answer or null if offer was ignored
   */
  async handleOffer(peerId, sdp) {
    console.log(`[WebRTC] Handling offer from ${peerId}`);

    let peerConnection = this.peerConnections.get(peerId);

    if (!peerConnection) {
      console.log(
        `[WebRTC] Creating new peer connection for ${peerId} (receiver)`,
      );
      peerConnection = this.createPeerConnection(peerId, true);
    }

    const polite = this._isPolite(peerId);
    const offerCollision =
      this.makingOffer.get(peerId) ||
      peerConnection.signalingState !== "stable";

    console.log(
      `[WebRTC] Offer from ${peerId}: polite=${polite}, collision=${offerCollision}, signalingState=${peerConnection.signalingState}`,
    );

    // Perfect Negotiation: ignore offer if we're impolite and there's a collision
    this.ignoreOffer.set(peerId, !polite && offerCollision);

    if (this.ignoreOffer.get(peerId)) {
      console.log(
        `[WebRTC] Ignoring offer from ${peerId} (impolite peer, collision detected)`,
      );
      return null;
    }

    try {
      // If we have a local offer, we need to rollback first (polite peer)
      if (peerConnection.signalingState === "have-local-offer") {
        console.log(`[WebRTC] Rolling back local offer for ${peerId}`);
        await peerConnection.setLocalDescription({ type: "rollback" });
      }

      await peerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
      console.log(`[WebRTC] Remote description set for ${peerId}`);

      // 处理待处理的 ICE candidates
      await this._processPendingIceCandidates(peerId);

      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      console.log(`[WebRTC] Created and set local answer for ${peerId}`);
      return answer;
    } catch (error) {
      console.error(`[WebRTC] Error handling offer from ${peerId}:`, error);
      throw error;
    }
  }

  /**
   * Handle an incoming answer (Perfect Negotiation)
   * @param {string} peerId - The ID of the remote peer
   * @param {RTCSessionDescriptionInit} sdp - The received answer SDP
   */
  async handleAnswer(peerId, sdp) {
    const peerConnection = this.peerConnections.get(peerId);
    if (!peerConnection) {
      console.warn(
        `[WebRTC] No peer connection found for ${peerId}, ignoring answer`,
      );
      return;
    }

    // 检查状态是否正确
    if (peerConnection.signalingState !== "have-local-offer") {
      console.warn(
        `[WebRTC] Ignoring answer from ${peerId}, wrong state: ${peerConnection.signalingState}`,
      );
      return;
    }

    await peerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
    console.log(`[WebRTC] Remote description (answer) set for ${peerId}`);

    // 处理待处理的 ICE candidates
    await this._processPendingIceCandidates(peerId);
  }

  /**
   * Add an ICE candidate to a peer connection
   * @param {string} peerId - The ID of the remote peer
   * @param {RTCIceCandidateInit} candidate - The ICE candidate
   */
  async addIceCandidate(peerId, candidate) {
    const peerConnection = this.peerConnections.get(peerId);
    if (!peerConnection) {
      console.warn(
        `[WebRTC] No peer connection found for ${peerId}, queuing ICE candidate`,
      );
      // 缓存 ICE candidate
      if (!this.pendingIceCandidates.has(peerId)) {
        this.pendingIceCandidates.set(peerId, []);
      }
      this.pendingIceCandidates.get(peerId).push(candidate);
      return;
    }

    // 检查远程描述是否已设置
    if (!peerConnection.remoteDescription) {
      console.warn(
        `[WebRTC] Remote description not set for ${peerId}, queuing ICE candidate`,
      );
      // 缓存 ICE candidate
      if (!this.pendingIceCandidates.has(peerId)) {
        this.pendingIceCandidates.set(peerId, []);
      }
      this.pendingIceCandidates.get(peerId).push(candidate);
      return;
    }

    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
      console.warn(
        `[WebRTC] Failed to add ICE candidate for ${peerId}:`,
        error.message,
      );
    }
  }

  /**
   * Process pending ICE candidates for a peer
   * @param {string} peerId - The ID of the remote peer
   */
  async _processPendingIceCandidates(peerId) {
    const pendingCandidates = this.pendingIceCandidates.get(peerId);
    if (!pendingCandidates || pendingCandidates.length === 0) {
      return;
    }

    const peerConnection = this.peerConnections.get(peerId);
    if (!peerConnection || !peerConnection.remoteDescription) {
      return;
    }

    console.log(
      `[WebRTC] Processing ${pendingCandidates.length} pending ICE candidates for ${peerId}`,
    );

    for (const candidate of pendingCandidates) {
      try {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (error) {
        console.warn(
          `[WebRTC] Failed to add pending ICE candidate for ${peerId}:`,
          error.message,
        );
      }
    }

    this.pendingIceCandidates.delete(peerId);
  }

  /**
   * Close a peer connection
   * @param {string} peerId - The ID of the remote peer
   */
  closePeerConnection(peerId) {
    const peerConnection = this.peerConnections.get(peerId);
    if (peerConnection) {
      peerConnection.close();
      this.peerConnections.delete(peerId);
    }
  }

  /**
   * Toggle audio track enabled state
   * @param {boolean} enabled - Whether audio should be enabled
   */
  toggleAudio(enabled) {
    if (this.localStream) {
      const audioTracks = this.localStream.getAudioTracks();
      audioTracks.forEach((track) => {
        track.enabled = enabled;
      });
    }
  }

  /**
   * Toggle video track enabled state
   * @param {boolean} enabled - Whether video should be enabled
   */
  toggleVideo(enabled) {
    if (this.localStream) {
      const videoTracks = this.localStream.getVideoTracks();
      videoTracks.forEach((track) => {
        track.enabled = enabled;
      });
    }
  }

  /**
   * Check if audio is currently enabled
   * @returns {boolean} Whether audio is enabled
   */
  isAudioEnabled() {
    if (this.localStream) {
      const audioTracks = this.localStream.getAudioTracks();
      return audioTracks.length > 0 && audioTracks[0].enabled;
    }
    return false;
  }

  /**
   * Check if video is currently enabled
   * @returns {boolean} Whether video is enabled
   */
  isVideoEnabled() {
    if (this.localStream) {
      const videoTracks = this.localStream.getVideoTracks();
      return videoTracks.length > 0 && videoTracks[0].enabled;
    }
    return false;
  }

  /**
   * Start screen sharing
   * @returns {Promise<MediaStream>} The screen share stream
   */
  async startScreenShare() {
    try {
      console.log("[WebRTC] Starting screen share...");

      if (typeof navigator === "undefined") {
        const e = new Error("Screen sharing is not available (no navigator)");
        e.name = "NotSupportedError";
        throw e;
      }

      if (typeof window !== "undefined" && window.isSecureContext === false) {
        const e = new Error("Screen sharing requires HTTPS or localhost");
        e.name = "SecurityError";
        throw e;
      }

      const mediaDevices = navigator.mediaDevices;
      const getDisplayMedia =
        mediaDevices && typeof mediaDevices.getDisplayMedia === "function"
          ? mediaDevices.getDisplayMedia.bind(mediaDevices)
          : typeof navigator.getDisplayMedia === "function"
            ? navigator.getDisplayMedia.bind(navigator)
            : null;

      if (!getDisplayMedia) {
        const e = new Error("Screen sharing is not supported in this browser");
        e.name = "NotSupportedError";
        throw e;
      }

      const constraints = this._buildScreenShareConstraints();
      this.screenStream = await getDisplayMedia(constraints);
      console.log(
        "[WebRTC] Screen stream obtained, tracks:",
        this.screenStream.getTracks().map((t) => `${t.kind}:${t.label}`),
      );

      // 获取实际的视频设置
      const videoTrack = this.screenStream.getVideoTracks()[0];
      if (videoTrack) {
        const settings = videoTrack.getSettings();
        console.log("[WebRTC] Actual screen share settings:", {
          width: settings.width,
          height: settings.height,
          frameRate: settings.frameRate,
        });
      }

      // 检查是否有音频轨道
      const audioTracks = this.screenStream.getAudioTracks();
      if (audioTracks.length > 0) {
        console.log(
          "[WebRTC] Screen share audio track obtained:",
          audioTracks[0].label,
        );
      } else if (this.screenShareSettings.audio) {
        console.log(
          "[WebRTC] No audio track in screen share (browser may not support it or user declined)",
        );
      }

      // Store original video track for restoration (if exists)
      if (this.localStream) {
        const videoTracks = this.localStream.getVideoTracks();
        if (videoTracks.length > 0) {
          this.originalVideoTrack = videoTracks[0];
        }
      }

      const screenTrack = this.screenStream.getVideoTracks()[0];

      // Handle screen share stop from browser UI
      screenTrack.onended = () => {
        this.stopScreenShare();
      };

      return this.screenStream;
    } catch (error) {
      console.error("[WebRTC] Failed to start screen share:", error);
      throw error;
    }
  }

  /**
   * Add screen share track to a peer connection
   * @param {string} peerId - The peer ID
   * @returns {Promise<{needsRenegotiation: boolean, needsNewConnection: boolean, needsIceRestart: boolean}>} Status
   */
  async addScreenShareToPeer(peerId) {
    const peerConnection = this.peerConnections.get(peerId);

    if (!this.screenStream) {
      console.log("[WebRTC] No screen stream available");
      return {
        needsRenegotiation: false,
        needsNewConnection: false,
        needsIceRestart: false,
      };
    }

    if (!peerConnection) {
      console.log(
        `[WebRTC] No peer connection for ${peerId}, need to create new one`,
      );
      return {
        needsRenegotiation: false,
        needsNewConnection: true,
        needsIceRestart: false,
      };
    }

    const screenVideoTrack = this.screenStream.getVideoTracks()[0];
    const screenAudioTrack = this.screenStream.getAudioTracks()[0];

    if (!screenVideoTrack) {
      console.log("[WebRTC] No video track in screen stream");
      return {
        needsRenegotiation: false,
        needsNewConnection: false,
        needsIceRestart: false,
      };
    }

    console.log(
      `[WebRTC] Screen video track - kind: ${screenVideoTrack.kind}, enabled: ${screenVideoTrack.enabled}, readyState: ${screenVideoTrack.readyState}`,
    );
    if (screenAudioTrack) {
      console.log(
        `[WebRTC] Screen audio track - kind: ${screenAudioTrack.kind}, enabled: ${screenAudioTrack.enabled}, readyState: ${screenAudioTrack.readyState}`,
      );
    }

    const senders = peerConnection.getSenders();
    console.log(
      `[WebRTC] Current senders for ${peerId}:`,
      senders.map((s) =>
        s.track ? `${s.track.kind}:${s.track.label}` : "null",
      ),
    );

    let needsRenegotiation = false;
    let needsIceRestart = false;

    // 处理视频轨道
    const videoSender = senders.find(
      (sender) => sender.track && sender.track.kind === "video",
    );

    if (videoSender) {
      console.log(`[WebRTC] Replacing existing video track for peer ${peerId}`);
      await videoSender.replaceTrack(screenVideoTrack);
      await this._applyVideoSenderMaxBitrate(
        videoSender,
        this.screenShareSettings.maxBitrateKbps,
        peerId,
      );
      console.log(
        `[WebRTC] Video track replaced successfully for peer ${peerId}`,
      );
      // replaceTrack 后总是需要重新协商以确保接收方能正确接收
      needsRenegotiation = true;
    } else {
      console.log(`[WebRTC] Adding new video track for peer ${peerId}`);
      const sender = peerConnection.addTrack(
        screenVideoTrack,
        this.screenStream,
      );
      await this._applyVideoSenderMaxBitrate(
        sender,
        this.screenShareSettings.maxBitrateKbps,
        peerId,
      );
      needsRenegotiation = true;
      needsIceRestart = true;
    }

    // 处理音频轨道（如果有）
    if (screenAudioTrack) {
      const audioSender = senders.find(
        (sender) => sender.track && sender.track.kind === "audio",
      );

      if (audioSender) {
        // 如果已有音频 sender，替换轨道
        console.log(
          `[WebRTC] Replacing existing audio track with screen audio for peer ${peerId}`,
        );
        // 保存原始音频轨道以便恢复
        if (!this.originalAudioTrack && this.localStream) {
          const localAudioTracks = this.localStream.getAudioTracks();
          if (localAudioTracks.length > 0) {
            this.originalAudioTrack = localAudioTracks[0];
          }
        }
        await audioSender.replaceTrack(screenAudioTrack);
        console.log(
          `[WebRTC] Audio track replaced successfully for peer ${peerId}`,
        );
      } else {
        // 添加新的音频轨道
        console.log(`[WebRTC] Adding screen audio track for peer ${peerId}`);
        peerConnection.addTrack(screenAudioTrack, this.screenStream);
        needsRenegotiation = true;
      }
    }

    return { needsRenegotiation, needsNewConnection: false, needsIceRestart };
  }

  /**
   * Stop screen sharing and restore original video
   * @returns {boolean} Whether there was an active screen share that was stopped
   */
  stopScreenShare() {
    const wasSharing = this.screenStream !== null;

    if (this.screenStream) {
      this.screenStream.getTracks().forEach((track) => track.stop());
      this.screenStream = null;
    }

    // Restore original tracks in all peer connections
    this.peerConnections.forEach((peerConnection, peerId) => {
      const senders = peerConnection.getSenders();

      // 恢复视频轨道
      const videoSender = senders.find(
        (sender) => sender.track && sender.track.kind === "video",
      );

      if (videoSender) {
        if (
          this.originalVideoTrack &&
          this.originalVideoTrack.readyState === "live"
        ) {
          console.log(
            `[WebRTC] Restoring original video track for peer ${peerId}`,
          );
          videoSender.replaceTrack(this.originalVideoTrack);
          this._applyVideoSenderMaxBitrate(videoSender, null, peerId);
        } else {
          console.log(`[WebRTC] Removing video sender for peer ${peerId}`);
          try {
            peerConnection.removeTrack(videoSender);
          } catch (e) {
            console.warn("[WebRTC] Failed to remove video track:", e);
          }
        }
      }

      // 恢复音频轨道
      const audioSender = senders.find(
        (sender) => sender.track && sender.track.kind === "audio",
      );

      if (
        audioSender &&
        this.originalAudioTrack &&
        this.originalAudioTrack.readyState === "live"
      ) {
        console.log(
          `[WebRTC] Restoring original audio track for peer ${peerId}`,
        );
        audioSender.replaceTrack(this.originalAudioTrack);
      }
    });

    this.originalAudioTrack = null;

    return wasSharing;
  }

  /**
   * Check if screen sharing is currently active
   * @returns {boolean} Whether screen sharing is active
   */
  isScreenSharing() {
    return this.screenStream !== null && this.screenStream.active;
  }

  /**
   * Close all connections and release resources
   */
  cleanup() {
    // Close all peer connections
    this.peerConnections.forEach((peerConnection) => {
      peerConnection.close();
    });
    this.peerConnections.clear();

    // Clear pending ICE candidates
    this.pendingIceCandidates.clear();

    // Clear Perfect Negotiation state
    this.makingOffer.clear();
    this.ignoreOffer.clear();

    // Stop local stream
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }

    // Stop screen stream
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((track) => track.stop());
      this.screenStream = null;
    }

    this.originalVideoTrack = null;
    this.originalAudioTrack = null;
  }
}

// Export for use in other modules (CommonJS for testing, global for browser)
/* eslint-disable no-undef */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    WebRTCManager,
    defaultMediaConstraints,
    screenShareConstraints,
    rtcConfig,
    defaultScreenShareSettings,
    resolutionMap,
  };
}
/* eslint-enable no-undef */
