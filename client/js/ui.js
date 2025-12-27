/**
 * UI Controller Module
 * 管理用户界面交互
 */

const UIController = (function () {
  // DOM 元素引用
  const elements = {
    // 表单
    joinFormContainer: null,
    joinRoomForm: null,
    roomIdInput: null,
    userNameInput: null,

    // 聊天室
    chatRoom: null,
    videoGrid: null,

    // 房间信息栏
    roomInfoBar: null,
    roomIdDisplay: null,
    btnCopyLink: null,

    // 控制按钮
    btnMute: null,
    btnVideo: null,
    btnScreenShare: null,
    btnScreenSettings: null,
    btnChat: null,
    btnLeave: null,

    // 聊天面板
    chatPanel: null,
    chatMessages: null,
    chatForm: null,
    chatInput: null,
    btnCloseChat: null,

    // 参与者面板
    participantsPanel: null,
    participantsList: null,

    // 屏幕共享设置弹窗
    screenShareSettingsModal: null,
    screenResolutionSelect: null,
    screenFramerateSelect: null,
    screenBitrateSelect: null,
    screenAudioCheckbox: null,
    btnCloseSettings: null,
    btnSaveSettings: null,

    // 状态指示器
    connectionStatus: null,
    notificationContainer: null,
  };

  // 当前用户 ID
  let currentUserId = null;

  // Guard to avoid registering global listeners multiple times.
  let fullscreenHandlersInitialized = false;

  function isMobileDevice() {
    try {
      return (
        typeof navigator !== "undefined" &&
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
      );
    } catch (e) {
      return false;
    }
  }

  function getFullscreenElement() {
    return (
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      null
    );
  }

  function attemptResumeVideo(video, reason = "unknown") {
    if (!video || !video.srcObject) return;

    const userId = video.dataset?.userId || "unknown";
    const stream = video.srcObject;

    const tryPlay = () =>
      video.play().then(() => {
        // If we had to enable controls as a fallback, hide them again once playback resumes.
        video.controls = false;
      });

    tryPlay().catch((err) => {
      console.warn(`[UI] Video play failed (${reason}) for ${userId}:`, err);

      // Some mobile browsers pause/freeze the element after fullscreen; reattach stream and retry.
      if (stream) {
        video.srcObject = null;
        video.srcObject = stream;
      }

      tryPlay().catch((err2) => {
        console.warn(
          `[UI] Video replay failed (${reason}) for ${userId}:`,
          err2,
        );

        // Last resort: show native controls so the user can tap play.
        if (isMobileDevice()) {
          video.controls = true;
        }
      });
    });
  }

  function resumeAllVideos(reason) {
    if (!elements.videoGrid) return;

    const videos = elements.videoGrid.querySelectorAll("video");
    videos.forEach((video) => attemptResumeVideo(video, reason));
  }

  function handleFullscreenChange() {
    // When exiting fullscreen, some mobile browsers pause video playback.
    if (!getFullscreenElement()) {
      resumeAllVideos("fullscreenchange");
    }
  }

  function setupFullscreenHandlers() {
    if (fullscreenHandlersInitialized) return;
    fullscreenHandlersInitialized = true;

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);
  }

  /**
   * 初始化 UI Controller
   */
  function init() {
    // 获取 DOM 元素引用
    elements.joinFormContainer = document.getElementById("join-form-container");
    elements.joinRoomForm = document.getElementById("join-room-form");
    elements.roomIdInput = document.getElementById("room-id");
    elements.userNameInput = document.getElementById("user-name");

    elements.chatRoom = document.getElementById("chat-room");
    elements.videoGrid = document.getElementById("video-grid");

    // 房间信息栏
    elements.roomInfoBar = document.getElementById("room-info-bar");
    elements.roomIdDisplay = document.getElementById("room-id-display");
    elements.btnCopyLink = document.getElementById("btn-copy-link");

    elements.btnMute = document.getElementById("btn-mute");
    elements.btnVideo = document.getElementById("btn-video");
    elements.btnScreenShare = document.getElementById("btn-screen-share");
    elements.btnScreenSettings = document.getElementById("btn-screen-settings");
    elements.btnChat = document.getElementById("btn-chat");
    elements.btnLeave = document.getElementById("btn-leave");

    elements.chatPanel = document.getElementById("chat-panel");
    elements.chatMessages = document.getElementById("chat-messages");
    elements.chatForm = document.getElementById("chat-form");
    elements.chatInput = document.getElementById("chat-input");
    elements.btnCloseChat = document.getElementById("btn-close-chat");

    elements.participantsPanel = document.getElementById("participants-panel");
    elements.participantsList = document.getElementById("participants-list");

    // 屏幕共享设置弹窗
    elements.screenShareSettingsModal = document.getElementById(
      "screen-share-settings-modal",
    );
    elements.screenResolutionSelect =
      document.getElementById("screen-resolution");
    elements.screenFramerateSelect =
      document.getElementById("screen-framerate");
    elements.screenBitrateSelect = document.getElementById("screen-bitrate");
    elements.screenAudioCheckbox = document.getElementById("screen-audio");
    elements.btnCloseSettings = document.getElementById("btn-close-settings");
    elements.btnSaveSettings = document.getElementById("btn-save-settings");

    elements.connectionStatus = document.getElementById("connection-status");
    elements.notificationContainer = document.getElementById(
      "notification-container",
    );

    // 绑定聊天面板事件
    if (elements.btnChat) {
      elements.btnChat.addEventListener("click", toggleChatPanel);
    }
    if (elements.btnCloseChat) {
      elements.btnCloseChat.addEventListener("click", toggleChatPanel);
    }

    // 绑定复制链接按钮事件
    if (elements.btnCopyLink) {
      elements.btnCopyLink.addEventListener("click", () => {
        if (window.copyRoomLink) {
          window.copyRoomLink();
        }
      });
    }

    // 绑定屏幕共享设置按钮事件
    if (elements.btnScreenSettings) {
      elements.btnScreenSettings.addEventListener(
        "click",
        showScreenShareSettings,
      );
    }
    if (elements.btnCloseSettings) {
      elements.btnCloseSettings.addEventListener(
        "click",
        hideScreenShareSettings,
      );
    }
    if (elements.btnSaveSettings) {
      elements.btnSaveSettings.addEventListener(
        "click",
        saveScreenShareSettings,
      );
    }
    // 点击模态框背景关闭
    if (elements.screenShareSettingsModal) {
      elements.screenShareSettingsModal.addEventListener("click", (e) => {
        if (e.target === elements.screenShareSettingsModal) {
          hideScreenShareSettings();
        }
      });
    }

    setupFullscreenHandlers();
  }

  /**
   * 设置当前用户 ID
   * @param {string} userId
   */
  function setCurrentUserId(userId) {
    currentUserId = userId;
  }

  /**
   * 设置房间 ID 输入框的值
   * @param {string} roomId
   */
  function setRoomIdInput(roomId) {
    if (elements.roomIdInput) {
      elements.roomIdInput.value = roomId;
    }
  }

  /**
   * 设置用户名输入框的值
   * @param {string} userName
   */
  function setUserNameInput(userName) {
    if (elements.userNameInput) {
      elements.userNameInput.value = userName;
    }
  }

  /**
   * 显示房间信息栏
   * @param {string} roomId
   */
  function showRoomInfo(roomId) {
    if (elements.roomInfoBar) {
      elements.roomInfoBar.classList.remove("hidden");
    }
    if (elements.roomIdDisplay) {
      elements.roomIdDisplay.textContent = roomId;
    }
  }

  /**
   * 隐藏房间信息栏
   */
  function hideRoomInfo() {
    if (elements.roomInfoBar) {
      elements.roomInfoBar.classList.add("hidden");
    }
  }

  /**
   * 显示聊天室界面
   */
  function showChatRoom() {
    if (elements.joinFormContainer) {
      elements.joinFormContainer.classList.add("hidden");
    }
    if (elements.chatRoom) {
      elements.chatRoom.classList.remove("hidden");
    }
  }

  /**
   * 显示加入表单
   */
  function showJoinForm() {
    if (elements.chatRoom) {
      elements.chatRoom.classList.add("hidden");
    }
    if (elements.joinFormContainer) {
      elements.joinFormContainer.classList.remove("hidden");
    }
    // 清空视频网格
    if (elements.videoGrid) {
      elements.videoGrid.innerHTML = "";
    }
    // 关闭聊天面板
    if (elements.chatPanel) {
      elements.chatPanel.classList.remove("open");
    }
  }

  /**
   * 添加视频元素
   * @param {string} userId 用户 ID
   * @param {MediaStream} stream 媒体流
   * @param {boolean} isLocal 是否为本地视频
   * @param {string} userName 用户名
   */
  function addVideoElement(userId, stream, isLocal = false, userName = "") {
    if (!elements.videoGrid) return;

    // 检查是否已存在
    let container = document.getElementById(`video-${userId}`);

    if (!container) {
      container = document.createElement("div");
      container.id = `video-${userId}`;
      container.className = `video-container${isLocal ? " local" : ""}`;

      const video = document.createElement("video");
      video.autoplay = true;
      video.playsInline = true;
      video.dataset.userId = userId;
      if (isLocal) {
        video.muted = true;
      }

      // iOS Safari: exiting native video fullscreen can pause the element; try to resume inline.
      video.addEventListener("webkitendfullscreen", () => {
        attemptResumeVideo(video, "webkitendfullscreen");
      });

      // Mobile fallback: allow tap-to-resume if the browser blocks autoplay after fullscreen exit.
      if (isMobileDevice()) {
        video.addEventListener("click", () => {
          if (!video.controls) {
            attemptResumeVideo(video, "user-tap");
          }
        });
      }

      // If we temporarily enabled native controls, hide them again once playback resumes.
      video.addEventListener("playing", () => {
        video.controls = false;
      });

      const label = document.createElement("div");
      label.className = "video-label";
      label.innerHTML = `<span class="user-name">${userName || (isLocal ? "我" : "参与者")}</span>`;

      // 全屏按钮
      const fullscreenBtn = document.createElement("button");
      fullscreenBtn.className = "btn-fullscreen";
      fullscreenBtn.innerHTML = "⛶";
      fullscreenBtn.title = "全屏";
      fullscreenBtn.onclick = (e) => {
        e.stopPropagation();
        toggleFullscreen(container, video);
      };

      // 视频控制栏（仅对远程视频显示）
      const controls = document.createElement("div");
      controls.className = "video-controls";

      if (!isLocal) {
        // 音量控制
        const volumeControl = document.createElement("div");
        volumeControl.className = "volume-control";

        const muteBtn = document.createElement("button");
        muteBtn.className = "video-ctrl-btn";
        muteBtn.innerHTML = "🔊";
        muteBtn.title = "静音";
        muteBtn.onclick = (e) => {
          e.stopPropagation();
          video.muted = !video.muted;
          muteBtn.innerHTML = video.muted ? "🔇" : "🔊";
          muteBtn.classList.toggle("active", video.muted);
          volumeSlider.value = video.muted ? 0 : video.volume * 100;
        };

        const volumeSlider = document.createElement("input");
        volumeSlider.type = "range";
        volumeSlider.className = "volume-slider";
        volumeSlider.min = "0";
        volumeSlider.max = "100";
        volumeSlider.value = "100";
        volumeSlider.oninput = (e) => {
          e.stopPropagation();
          const value = volumeSlider.value / 100;
          video.volume = value;
          video.muted = value === 0;
          muteBtn.innerHTML = value === 0 ? "🔇" : "🔊";
          muteBtn.classList.toggle("active", value === 0);
        };

        volumeControl.appendChild(muteBtn);
        volumeControl.appendChild(volumeSlider);
        controls.appendChild(volumeControl);
      }

      // 视频信息
      const videoInfo = document.createElement("div");
      videoInfo.className = "video-info";

      const resolution = document.createElement("span");
      resolution.className = "video-resolution";
      resolution.textContent = "--";

      const audioIndicator = document.createElement("span");
      audioIndicator.className = "audio-indicator";
      audioIndicator.innerHTML = "🔇";
      audioIndicator.title = "无音频";

      const status = document.createElement("span");
      status.className = "video-status";
      status.innerHTML = '<span class="live-dot"></span> LIVE';

      videoInfo.appendChild(resolution);
      videoInfo.appendChild(audioIndicator);
      videoInfo.appendChild(status);
      controls.appendChild(videoInfo);

      // 画中画按钮（如果支持）
      if (
        "pictureInPictureEnabled" in document &&
        document.pictureInPictureEnabled
      ) {
        const pipBtn = document.createElement("button");
        pipBtn.className = "video-ctrl-btn";
        pipBtn.innerHTML = "📺";
        pipBtn.title = "画中画";
        pipBtn.onclick = async (e) => {
          e.stopPropagation();
          try {
            if (document.pictureInPictureElement === video) {
              await document.exitPictureInPicture();
            } else {
              await video.requestPictureInPicture();
            }
          } catch (err) {
            console.warn("PiP failed:", err);
          }
        };
        controls.appendChild(pipBtn);
      }

      // 双击视频也可以全屏
      container.ondblclick = () => {
        toggleFullscreen(container, video);
      };

      container.appendChild(video);
      container.appendChild(label);
      container.appendChild(fullscreenBtn);
      container.appendChild(controls);
      elements.videoGrid.appendChild(container);

      // 监听视频元数据加载，更新分辨率显示
      video.onloadedmetadata = () => {
        updateVideoResolution(video, resolution);
        updateAudioIndicator(video, audioIndicator);
      };

      // 定期更新分辨率和音频状态（因为 WebRTC 流可能会变化）
      const updateInterval = setInterval(() => {
        if (!document.getElementById(`video-${userId}`)) {
          clearInterval(updateInterval);
          return;
        }
        updateVideoResolution(video, resolution);
        updateAudioIndicator(video, audioIndicator);
      }, 3000);
    }

    // 设置视频流
    const video = container.querySelector("video");
    if (video && stream) {
      console.log(
        `[UI] Setting video stream for ${userId}, tracks:`,
        stream.getTracks().map((t) => `${t.kind}:${t.enabled}:${t.readyState}`),
      );

      // 如果已有流，检查是否是同一个流
      if (video.srcObject) {
        if (video.srcObject === stream) {
          console.log(`[UI] Same stream already set for ${userId}, skipping`);
          return;
        }
        console.log(`[UI] Replacing existing stream for ${userId}`);
        // 不要停止旧流的轨道，因为它们可能仍在使用
      }

      video.srcObject = stream;

      // 监听流的变化
      stream.onaddtrack = (event) => {
        console.log(
          `[UI] Track added to stream for ${userId}:`,
          event.track.kind,
        );
      };

      stream.onremovetrack = (event) => {
        console.log(
          `[UI] Track removed from stream for ${userId}:`,
          event.track.kind,
        );
      };

      // 监听视频轨道的状态变化
      stream.getVideoTracks().forEach((track) => {
        track.onmute = () => {
          console.log(
            `[UI] Video track muted for ${userId}, readyState: ${track.readyState}, muted: ${track.muted}`,
          );
          // 轨道 muted 时添加视觉提示
          container.classList.add("track-muted");
        };
        track.onunmute = () => {
          console.log(
            `[UI] Video track unmuted for ${userId}, readyState: ${track.readyState}`,
          );
          container.classList.remove("track-muted");
          // 轨道恢复时尝试重新播放
          video.play().catch((err) => {
            console.warn(`[UI] Video replay failed for ${userId}:`, err);
          });
        };
        track.onended = () => {
          console.log(`[UI] Video track ended for ${userId}`);
        };

        // 检查轨道初始状态
        console.log(
          `[UI] Initial track state for ${userId}: muted=${track.muted}, enabled=${track.enabled}, readyState=${track.readyState}`,
        );
      });

      // 等待视频元数据加载后再播放
      video.onloadedmetadata = () => {
        console.log(
          `[UI] Video metadata loaded for ${userId}, dimensions: ${video.videoWidth}x${video.videoHeight}`,
        );
        video
          .play()
          .then(() => {
            console.log(
              `[UI] Video playing for ${userId}, container size: ${container.offsetWidth}x${container.offsetHeight}`,
            );
          })
          .catch((err) => {
            console.warn(`[UI] Video autoplay failed for ${userId}:`, err);
          });
      };

      // 监听视频播放状态
      video.onplaying = () => {
        console.log(`[UI] Video onplaying event for ${userId}`);
      };

      video.onstalled = () => {
        console.log(`[UI] Video stalled for ${userId}`);
      };

      video.onwaiting = () => {
        console.log(`[UI] Video waiting for ${userId}`);
      };

      // 如果元数据已经加载，直接播放
      if (video.readyState >= 1) {
        video
          .play()
          .then(() => {
            console.log(`[UI] Video playing immediately for ${userId}`);
          })
          .catch((err) => {
            console.warn(`[UI] Video autoplay failed for ${userId}:`, err);
          });
      }

      // 设置一个定时器，如果 3 秒后视频还没有播放，尝试重新播放
      setTimeout(() => {
        if (video.paused && video.srcObject) {
          console.log(
            `[UI] Video still paused after 3s for ${userId}, attempting replay`,
          );
          video.play().catch((err) => {
            console.warn(
              `[UI] Delayed video replay failed for ${userId}:`,
              err,
            );
          });
        }
      }, 3000);
    }

    updateVideoGrid();
  }

  /**
   * 移除视频元素
   * @param {string} userId 用户 ID
   */
  function removeVideoElement(userId) {
    const container = document.getElementById(`video-${userId}`);
    if (container) {
      // 停止视频流
      const video = container.querySelector("video");
      if (video && video.srcObject) {
        video.srcObject.getTracks().forEach((track) => track.stop());
        video.srcObject = null;
      }
      container.remove();
      updateVideoGrid();
    }
  }

  /**
   * 更新视频网格布局
   */
  function updateVideoGrid() {
    if (!elements.videoGrid) return;

    const count = elements.videoGrid.children.length;
    elements.videoGrid.classList.toggle("single-participant", count === 1);
  }

  /**
   * 切换视频全屏
   * @param {HTMLElement} container 视频容器
   * @param {HTMLVideoElement} video 视频元素
   */
  function toggleFullscreen(container, video) {
    const fullscreenElement = getFullscreenElement();
    const isNativeVideoFullscreen = !!(
      video &&
      typeof video.webkitDisplayingFullscreen === "boolean" &&
      video.webkitDisplayingFullscreen
    );
    const isFullscreen = !!fullscreenElement || isNativeVideoFullscreen;

    if (!isFullscreen) {
      // 进入全屏 - 优先使用容器全屏（保留控制栏），移动端使用视频全屏
      const isMobile = isMobileDevice();
      const element = isMobile ? video : container;

      // 尝试各种全屏 API
      if (element.requestFullscreen) {
        element.requestFullscreen().catch((err) => {
          console.warn("[UI] Fullscreen request failed:", err);
          // 如果容器全屏失败，尝试视频全屏
          if (element !== video && video.requestFullscreen) {
            video
              .requestFullscreen()
              .catch((e) =>
                console.warn("[UI] Video fullscreen also failed:", e),
              );
          }
        });
      } else if (element.webkitRequestFullscreen) {
        element.webkitRequestFullscreen();
      } else if (video.webkitEnterFullscreen) {
        // iOS Safari 特殊处理 - 只支持视频元素全屏
        video.webkitEnterFullscreen();
      } else if (element.mozRequestFullScreen) {
        element.mozRequestFullScreen();
      } else if (element.msRequestFullscreen) {
        element.msRequestFullscreen();
      } else {
        console.warn("[UI] Fullscreen API not supported");
      }
    } else {
      // 退出全屏
      if (fullscreenElement) {
        if (document.exitFullscreen) {
          const p = document.exitFullscreen();
          if (p && typeof p.finally === "function") {
            p.finally(() => attemptResumeVideo(video, "exitFullscreen"));
          } else {
            attemptResumeVideo(video, "exitFullscreen");
          }
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
          attemptResumeVideo(video, "exitFullscreen");
        } else if (document.mozCancelFullScreen) {
          document.mozCancelFullScreen();
          attemptResumeVideo(video, "exitFullscreen");
        } else if (document.msExitFullscreen) {
          document.msExitFullscreen();
          attemptResumeVideo(video, "exitFullscreen");
        }
      } else if (
        isNativeVideoFullscreen &&
        video &&
        video.webkitExitFullscreen
      ) {
        // iOS Safari native fullscreen mode.
        try {
          video.webkitExitFullscreen();
        } catch (e) {
          console.warn("[UI] webkitExitFullscreen failed:", e);
        }
        attemptResumeVideo(video, "exitFullscreen");
      }
    }
  }

  /**
   * 更新视频分辨率和帧率显示
   * @param {HTMLVideoElement} video 视频元素
   * @param {HTMLElement} resolutionEl 分辨率显示元素
   */
  function updateVideoResolution(video, resolutionEl) {
    if (video.videoWidth && video.videoHeight) {
      const width = video.videoWidth;
      const height = video.videoHeight;
      let resLabel = `${width}×${height}`;

      // 添加常见分辨率标签
      if (width >= 3840) resLabel = "4K";
      else if (width >= 2560) resLabel = "1440p";
      else if (width >= 1920) resLabel = "1080p";
      else if (width >= 1280) resLabel = "720p";
      else if (width >= 854) resLabel = "480p";
      else resLabel = `${width}×${height}`;

      // 尝试获取帧率
      let frameRate = null;
      if (video.srcObject) {
        const videoTracks = video.srcObject.getVideoTracks();
        if (videoTracks.length > 0) {
          const settings = videoTracks[0].getSettings();
          if (settings.frameRate) {
            frameRate = Math.round(settings.frameRate);
          }
        }
      }

      // 显示分辨率和帧率
      if (frameRate) {
        resolutionEl.textContent = `${resLabel} ${frameRate}fps`;
      } else {
        resolutionEl.textContent = resLabel;
      }
    }
  }

  /**
   * 更新音频指示器
   * @param {HTMLVideoElement} video 视频元素
   * @param {HTMLElement} audioEl 音频指示器元素
   */
  function updateAudioIndicator(video, audioEl) {
    if (video.srcObject) {
      const audioTracks = video.srcObject.getAudioTracks();
      const hasAudio =
        audioTracks.length > 0 &&
        audioTracks[0].enabled &&
        audioTracks[0].readyState === "live";
      audioEl.innerHTML = hasAudio ? "🔊" : "🔇";
      audioEl.title = hasAudio ? "有音频" : "无音频";
      audioEl.classList.toggle("has-audio", hasAudio);
    }
  }

  /**
   * 更新视频元素的屏幕共享指示器
   * @param {string} userId 用户 ID
   * @param {boolean} isSharing 是否正在共享
   */
  function updateScreenShareIndicator(userId, isSharing) {
    const container = document.getElementById(`video-${userId}`);
    if (!container) return;

    // 添加或移除 screen-share 类（用于取消镜像）
    container.classList.toggle("screen-share", isSharing);

    const label = container.querySelector(".video-label");
    if (!label) return;

    let indicator = label.querySelector(".screen-share-indicator");

    if (isSharing && !indicator) {
      indicator = document.createElement("span");
      indicator.className = "screen-share-indicator";
      indicator.textContent = "🖥️ 共享中";
      label.appendChild(indicator);
    } else if (!isSharing && indicator) {
      indicator.remove();
    }
  }

  /**
   * 更新静音按钮状态
   * @param {boolean} isMuted 是否静音
   */
  function updateMuteButton(isMuted) {
    if (!elements.btnMute) return;

    const icon = elements.btnMute.querySelector(".icon");
    const label = elements.btnMute.querySelector(".btn-label");

    elements.btnMute.classList.toggle("active", isMuted);

    if (icon) {
      icon.className = `icon ${isMuted ? "icon-mic-off" : "icon-mic"}`;
    }
    if (label) {
      label.textContent = isMuted ? "取消静音" : "静音";
    }
  }

  /**
   * 更新视频按钮状态
   * @param {boolean} isVideoOff 视频是否关闭
   */
  function updateVideoButton(isVideoOff) {
    if (!elements.btnVideo) return;

    const icon = elements.btnVideo.querySelector(".icon");
    const label = elements.btnVideo.querySelector(".btn-label");

    elements.btnVideo.classList.toggle("active", isVideoOff);

    if (icon) {
      icon.className = `icon ${isVideoOff ? "icon-video-off" : "icon-video"}`;
    }
    if (label) {
      label.textContent = isVideoOff ? "开启视频" : "关闭视频";
    }
  }

  /**
   * 更新屏幕共享按钮状态
   * @param {boolean} isSharing 是否正在共享
   */
  function updateScreenShareButton(isSharing) {
    if (!elements.btnScreenShare) return;

    const icon = elements.btnScreenShare.querySelector(".icon");
    const label = elements.btnScreenShare.querySelector(".btn-label");

    elements.btnScreenShare.classList.toggle("active", isSharing);

    if (icon) {
      icon.className = `icon ${isSharing ? "icon-screen-active" : "icon-screen"}`;
    }
    if (label) {
      label.textContent = isSharing ? "停止共享" : "共享屏幕";
    }
  }

  /**
   * 切换聊天面板显示
   */
  function toggleChatPanel() {
    if (elements.chatPanel) {
      const isOpen = elements.chatPanel.classList.toggle("open");

      if (elements.btnChat) {
        elements.btnChat.classList.toggle("active", isOpen);
        const label = elements.btnChat.querySelector(".btn-label");
        if (label) {
          label.textContent = isOpen ? "关闭" : "聊天";
        }
      }
    }
  }

  /**
   * 显示屏幕共享设置弹窗
   */
  function showScreenShareSettings() {
    if (elements.screenShareSettingsModal) {
      // 加载当前设置
      if (window.getScreenShareSettings) {
        const settings = window.getScreenShareSettings();
        if (elements.screenResolutionSelect) {
          elements.screenResolutionSelect.value = settings.resolution;
        }
        if (elements.screenFramerateSelect) {
          elements.screenFramerateSelect.value = settings.frameRate.toString();
        }
        if (elements.screenBitrateSelect) {
          const bitrate =
            typeof settings.maxBitrateKbps === "number" &&
            settings.maxBitrateKbps > 0
              ? settings.maxBitrateKbps.toString()
              : "auto";
          elements.screenBitrateSelect.value = bitrate;
          if (!elements.screenBitrateSelect.value) {
            elements.screenBitrateSelect.value = "auto";
          }
        }
        if (elements.screenAudioCheckbox) {
          elements.screenAudioCheckbox.checked = settings.audio !== false;
        }
      }
      elements.screenShareSettingsModal.classList.remove("hidden");
    }
  }

  /**
   * 隐藏屏幕共享设置弹窗
   */
  function hideScreenShareSettings() {
    if (elements.screenShareSettingsModal) {
      elements.screenShareSettingsModal.classList.add("hidden");
    }
  }

  /**
   * 保存屏幕共享设置
   */
  function saveScreenShareSettings() {
    const resolution = elements.screenResolutionSelect
      ? elements.screenResolutionSelect.value
      : "1080p";
    const frameRate = elements.screenFramerateSelect
      ? parseInt(elements.screenFramerateSelect.value, 10)
      : 30;
    const maxBitrateKbps = elements.screenBitrateSelect
      ? elements.screenBitrateSelect.value === "auto"
        ? null
        : parseInt(elements.screenBitrateSelect.value, 10)
      : null;
    const audio = elements.screenAudioCheckbox
      ? elements.screenAudioCheckbox.checked
      : true;

    if (window.updateScreenShareSettings) {
      window.updateScreenShareSettings({
        resolution,
        frameRate,
        audio,
        maxBitrateKbps:
          typeof maxBitrateKbps === "number" && Number.isFinite(maxBitrateKbps)
            ? maxBitrateKbps
            : null,
      });
    }

    hideScreenShareSettings();
    showNotification("屏幕共享设置已保存", "success");
  }

  /**
   * 添加聊天消息到面板
   * @param {Object} message 消息对象
   */
  function addChatMessage(message) {
    if (!elements.chatMessages) return;

    const isOwn = message.senderId === currentUserId;

    const messageEl = document.createElement("div");
    messageEl.className = `chat-message${isOwn ? " own" : ""}`;

    const timestamp = new Date(message.timestamp).toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    });

    messageEl.innerHTML = `
      <div class="chat-message-header">
        <span class="chat-message-sender">${isOwn ? "我" : message.senderName}</span>
        <span class="chat-message-time">${timestamp}</span>
      </div>
      <div class="chat-message-content">${escapeHtml(message.content)}</div>
    `;

    elements.chatMessages.appendChild(messageEl);

    // 滚动到底部
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
  }

  /**
   * 清空聊天消息
   */
  function clearChatMessages() {
    if (elements.chatMessages) {
      elements.chatMessages.innerHTML = "";
    }
  }

  /**
   * 加载聊天历史
   * @param {Array} messages 消息数组
   */
  function loadChatHistory(messages) {
    clearChatMessages();
    if (Array.isArray(messages)) {
      messages.forEach((msg) => addChatMessage(msg));
    }
  }

  /**
   * 显示参与者列表
   * @param {Array} participants 参与者数组
   */
  function showParticipantList(participants) {
    if (!elements.participantsList) return;

    elements.participantsList.innerHTML = "";

    participants.forEach((participant) => {
      const li = document.createElement("li");
      const isMe = participant.id === currentUserId;
      const initial = (participant.name || "?").charAt(0).toUpperCase();

      li.innerHTML = `
        <div class="participant-avatar">${initial}</div>
        <span class="participant-name">${escapeHtml(participant.name)}</span>
        ${isMe ? '<span class="participant-you">(我)</span>' : ""}
      `;

      elements.participantsList.appendChild(li);
    });
  }

  /**
   * 显示通知
   * @param {string} message 通知消息
   * @param {string} type 通知类型 ('info' | 'error' | 'success')
   */
  function showNotification(message, type = "info") {
    if (!elements.notificationContainer) return;

    const notification = document.createElement("div");
    notification.className = `notification ${type}`;
    notification.textContent = message;

    elements.notificationContainer.appendChild(notification);

    // 3秒后移除
    setTimeout(() => {
      notification.remove();
    }, 3000);
  }

  /**
   * 更新连接状态显示
   * @param {string} status 状态 ('connecting' | 'connected' | 'disconnected' | 'reconnecting')
   */
  function updateConnectionStatus(status) {
    if (!elements.connectionStatus) return;

    const statusText = elements.connectionStatus.querySelector(".status-text");

    // 移除所有状态类
    elements.connectionStatus.classList.remove(
      "connecting",
      "connected",
      "disconnected",
      "reconnecting",
    );

    // 添加当前状态类
    elements.connectionStatus.classList.add(status);

    // 更新文本
    const statusMessages = {
      connecting: "连接中...",
      connected: "已连接",
      disconnected: "未连接",
      reconnecting: "重新连接中...",
    };

    if (statusText) {
      statusText.textContent = statusMessages[status] || status;
    }
  }

  /**
   * 获取表单数据
   * @returns {Object} 表单数据
   */
  function getJoinFormData() {
    return {
      roomId: elements.roomIdInput ? elements.roomIdInput.value.trim() : "",
      userName: elements.userNameInput
        ? elements.userNameInput.value.trim()
        : "",
    };
  }

  /**
   * 获取聊天输入内容
   * @returns {string} 输入内容
   */
  function getChatInput() {
    return elements.chatInput ? elements.chatInput.value : "";
  }

  /**
   * 清空聊天输入框
   */
  function clearChatInput() {
    if (elements.chatInput) {
      elements.chatInput.value = "";
    }
  }

  /**
   * HTML 转义
   * @param {string} text 原始文本
   * @returns {string} 转义后的文本
   */
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  /**
   * 获取 DOM 元素引用
   * @returns {Object} 元素引用对象
   */
  function getElements() {
    return elements;
  }

  // 公开 API
  return {
    init,
    setCurrentUserId,
    setRoomIdInput,
    setUserNameInput,
    showRoomInfo,
    hideRoomInfo,
    showChatRoom,
    showJoinForm,
    addVideoElement,
    removeVideoElement,
    updateVideoGrid,
    updateScreenShareIndicator,
    updateMuteButton,
    updateVideoButton,
    updateScreenShareButton,
    toggleChatPanel,
    showScreenShareSettings,
    hideScreenShareSettings,
    addChatMessage,
    clearChatMessages,
    loadChatHistory,
    showParticipantList,
    showNotification,
    updateConnectionStatus,
    getJoinFormData,
    getChatInput,
    clearChatInput,
    getElements,
  };
})();

// 如果在 Node.js 环境中（用于测试）
if (typeof module !== "undefined" && module.exports) {
  module.exports = UIController;
}
