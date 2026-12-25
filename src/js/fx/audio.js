/* 七步杀 · WebAudio 现场合成音频模块
 * ------------------------------------------------------------------
 * 零音频文件：所有音效与 BGM 均由 振荡器 + 噪声缓冲 + 包络 实时合成。
 * 对外暴露 window.SFX（同时兼容 CommonJS / node --check）；无外部 import。
 * 契约：CONTRACT.md 第 5 节 —— sfx(kind) / bgm(kind)，engine 不 import 本模块。
 */
(function (root) {
  'use strict';

  // ---- 环境探测（无 window / 无 AudioContext 时全模块降级为空操作） ----
  var AudioCtx = null;
  if (root && typeof root.AudioContext !== 'undefined') {
    AudioCtx = root.AudioContext;
  } else if (root && typeof root.webkitAudioContext !== 'undefined') {
    AudioCtx = root.webkitAudioContext;
  }

  var MASTER_GAIN = 0.8;   // 总线总增益，留头部空间给压缩器
  var LOOKAHEAD = 0.25;    // BGM 调度前瞻（秒），抵消移动端定时器抖动

  // ---- 内部状态 ----
  var ctx = null;
  var master = null;
  var sfxBus = null;
  var bgmBus = null;
  var comp = null;
  var noiseBuffer = null;

  var enabled = true;
  var unlocked = false;

  var bgmWanted = 'none';                                    // 用户/UI 期望的场景
  var bgmState = { kind: 'none', timer: null, nextTime: 0, step: 0 };

  // ------------------------------------------------------------------
  // 底层合成原语
  // ------------------------------------------------------------------

  /** 白噪声缓冲（1 秒，循环取用），只创建一次，避免每次 sfx 分配内存。 */
  function makeNoiseBuffer() {
    try {
      var len = Math.max(1, Math.floor(ctx.sampleRate * 1));
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    } catch (e) {
      return null;
    }
  }

  /**
   * 指数 ADSR 包络。用 0.0001 作对数底，绝不 ramp 到 0（WebAudio 会抛错）。
   * 返回包络总时长，供 source.stop() 使用。
   */
  function env(param, t0, peak, attack, hold, release) {
    var p = Math.max(0.0002, peak || 0.0002);
    var a = Math.max(0.002, attack || 0.002);
    var h = Math.max(0, hold || 0);
    var r = Math.max(0.02, release || 0.02);
    try {
      param.cancelScheduledValues(t0);
      param.setValueAtTime(0.0001, t0);
      param.exponentialRampToValueAtTime(p, t0 + a);
      if (h > 0) param.setValueAtTime(p, t0 + a + h);
      param.exponentialRampToValueAtTime(0.0001, t0 + a + h + r);
    } catch (e) {}
    return a + h + r;
  }

  /**
   * 单个振荡器声部。默认附带 ±8 音分随机 detune 与 ±6% 增益抖动，
   * 使同帧触发多个同类音效时不会相位相干叠出爆音。
   */
  function tone(o) {
    if (!ctx || !sfxBus) return null;
    try {
      var t0 = Math.max(ctx.currentTime + 0.001, o.t || 0);
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      var f0 = Math.max(20, o.freq || 440);
      var peak = (o.gain != null ? o.gain : 0.12) * (0.94 + Math.random() * 0.12);
      var det = o.detune != null ? o.detune : (Math.random() * 2 - 1) * 8;

      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(f0, t0);
      if (o.slideTo) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, o.slideTo), t0 + Math.max(0.01, o.slideDur || o.dur || 0.2)
        );
      }
      if (typeof osc.detune !== 'undefined') osc.detune.setValueAtTime(det, t0);

      var total = env(g.gain, t0, peak, o.attack, o.hold, o.dur);
      osc.connect(g);
      g.connect(o.bus || sfxBus);
      osc.start(t0);
      osc.stop(t0 + total + 0.05);
      return osc;
    } catch (e) {
      return null;
    }
  }

  /** 单个噪声声部：白噪声 → 带通/低通/高通（可扫频）→ 包络。 */
  function noise(o) {
    if (!ctx || !noiseBuffer || !sfxBus) return null;
    try {
      var t0 = Math.max(ctx.currentTime + 0.001, o.t || 0);
      var src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      var flt = ctx.createBiquadFilter();
      flt.type = o.filter || 'bandpass';
      flt.frequency.setValueAtTime(Math.max(40, o.freq || 1200), t0);
      if (o.sweepTo) {
        flt.frequency.exponentialRampToValueAtTime(
          Math.max(40, o.sweepTo), t0 + Math.max(0.01, o.sweepDur || o.dur || 0.2)
        );
      }
      flt.Q.value = o.q != null ? o.q : 1;
      var g = ctx.createGain();
      var peak = (o.gain != null ? o.gain : 0.08) * (0.94 + Math.random() * 0.12);
      var total = env(g.gain, t0, peak, o.attack, o.hold, o.dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(o.bus || sfxBus);
      src.start(t0);
      src.stop(t0 + total + 0.05);
      return src;
    } catch (e) {
      return null;
    }
  }

  /**  Opportunistic 的极轻"空气层"，给纯音类音效添一点真实感。 */
  function air(t, freq, gain) {
    noise({
      t: t, filter: 'highpass', freq: freq || 4500,
      gain: gain || 0.012, attack: 0.006, dur: 0.18
    });
  }

  // ------------------------------------------------------------------
  // 音效配方表 —— 每种 = 振荡器 + 噪声 + 包络，时长 0.05 ~ 0.8s
  // ------------------------------------------------------------------
  var RECIPES = {
    // ===== 契约第 5 节 13 个必选事件 =====

    // 摸牌：纸张从牌堆滑出，带通噪声下扫
    draw: function (t) {
      noise({ t: t, filter: 'bandpass', freq: 2400, sweepTo: 700, q: 1.2, gain: 0.075, attack: 0.004, dur: 0.13 });
      tone({ t: t + 0.015, type: 'triangle', freq: 520, slideTo: 370, slideDur: 0.09, gain: 0.02, dur: 0.10 });
    },

    // 出牌：卡牌拍在桌面的木质闷响 + 纸边擦声
    playCard: function (t) {
      noise({ t: t, filter: 'bandpass', freq: 1300, sweepTo: 480, q: 0.9, gain: 0.10, attack: 0.002, dur: 0.075 });
      tone({ t: t, type: 'triangle', freq: 195, slideTo: 95, slideDur: 0.08, gain: 0.14, dur: 0.11 });
    },

    // 杀：金属出鞘，高频刮擦 + 快速下劈 + 刀鸣泛音
    kill: function (t) {
      noise({ t: t, filter: 'highpass', freq: 2600, sweepTo: 850, q: 0.7, gain: 0.13, attack: 0.002, dur: 0.15 });
      tone({ t: t, type: 'sawtooth', freq: 880, slideTo: 180, slideDur: 0.13, gain: 0.10, dur: 0.17 });
      tone({ t: t + 0.02, type: 'sine', freq: 1760, gain: 0.032, dur: 0.11 });
      noise({ t: t + 0.12, filter: 'highpass', freq: 5200, gain: 0.025, attack: 0.002, dur: 0.08 });
    },

    // 闪：破风闪身，带通噪声快速上扫后收束
    dodge: function (t) {
      noise({ t: t, filter: 'bandpass', freq: 650, sweepTo: 3300, sweepDur: 0.11, q: 1.6, gain: 0.11, attack: 0.035, hold: 0.02, dur: 0.14 });
      tone({ t: t + 0.02, type: 'sine', freq: 340, slideTo: 620, slideDur: 0.10, gain: 0.025, dur: 0.13 });
    },

    // 受伤：低频闷击 + 短促浊音
    damage: function (t) {
      tone({ t: t, type: 'sine', freq: 135, slideTo: 55, slideDur: 0.16, gain: 0.22, dur: 0.20 });
      noise({ t: t, filter: 'lowpass', freq: 800, sweepTo: 240, q: 0.6, gain: 0.11, attack: 0.002, dur: 0.12 });
      tone({ t: t, type: 'triangle', freq: 220, slideTo: 110, slideDur: 0.08, gain: 0.045, dur: 0.10 });
    },

    // 桃：柔和上行三音铃，回血治愈
    peach: function (t) {
      var notes = [523.25, 659.25, 783.99];
      for (var i = 0; i < notes.length; i++) {
        tone({ t: t + i * 0.06, type: 'sine', freq: notes[i], gain: 0.09, attack: 0.006, dur: 0.24 });
      }
      air(t + 0.12, 6000, 0.010);
    },

    // 锦囊：法术嗡鸣，低频底噪 + 上行泛音 + 金属摩擦
    trick: function (t) {
      tone({ t: t, type: 'sine', freq: 110, gain: 0.085, attack: 0.025, dur: 0.35 });
      tone({ t: t + 0.03, type: 'triangle', freq: 660, slideTo: 990, slideDur: 0.22, gain: 0.05, attack: 0.02, dur: 0.28 });
      noise({ t: t, filter: 'bandpass', freq: 1400, sweepTo: 2700, q: 3, gain: 0.035, attack: 0.04, dur: 0.30 });
    },

    // 装备：金属扣合的双响 clink
    equip: function (t) {
      tone({ t: t, type: 'square', freq: 1180, gain: 0.055, dur: 0.06 });
      tone({ t: t + 0.052, type: 'square', freq: 1760, gain: 0.045, dur: 0.09 });
      noise({ t: t + 0.052, filter: 'highpass', freq: 3200, gain: 0.055, attack: 0.002, dur: 0.065 });
    },

    // 判定：铜铃双泛音，清脆带余韵
    judge: function (t) {
      tone({ t: t, type: 'sine', freq: 1046.5, gain: 0.085, dur: 0.42 });
      tone({ t: t + 0.008, type: 'sine', freq: 1568, gain: 0.045, dur: 0.36 });
      noise({ t: t, filter: 'highpass', freq: 5000, gain: 0.016, attack: 0.002, dur: 0.10 });
    },

    // 胜利：大调上行琶音 C-E-G-C，明亮开阔
    win: function (t) {
      var notes = [523.25, 659.25, 783.99, 1046.5];
      for (var i = 0; i < notes.length; i++) {
        tone({ t: t + i * 0.09, type: 'triangle', freq: notes[i], gain: 0.10, attack: 0.01, dur: 0.32 });
        tone({ t: t + i * 0.09, type: 'sine', freq: notes[i] * 2, gain: 0.025, attack: 0.01, dur: 0.22 });
      }
      noise({ t: t + 0.27, filter: 'highpass', freq: 6000, gain: 0.03, attack: 0.03, dur: 0.35 });
    },

    // 失败：小调下行，缓慢沉落
    lose: function (t) {
      var notes = [392.00, 349.23, 293.66, 220.00];
      for (var i = 0; i < notes.length; i++) {
        tone({ t: t + i * 0.12, type: 'triangle', freq: notes[i], gain: 0.10, attack: 0.02, dur: 0.34 });
      }
      noise({ t: t + 0.1, filter: 'lowpass', freq: 500, gain: 0.03, attack: 0.06, dur: 0.45 });
    },

    // 回合开始：梆子/木鱼一记，提示轮到你
    turnStart: function (t) {
      tone({ t: t, type: 'triangle', freq: 330, slideTo: 215, slideDur: 0.06, gain: 0.13, dur: 0.13 });
      noise({ t: t, filter: 'bandpass', freq: 950, q: 1.5, gain: 0.07, attack: 0.002, dur: 0.085 });
    },

    // 技能：灵光上扬，双振荡器滑音 + 高频闪粉
    skill: function (t) {
      tone({ t: t, type: 'sine', freq: 440, slideTo: 880, slideDur: 0.22, gain: 0.10, attack: 0.01, dur: 0.27 });
      tone({ t: t + 0.04, type: 'triangle', freq: 660, slideTo: 1320, slideDur: 0.20, gain: 0.045, attack: 0.01, dur: 0.24 });
      noise({ t: t, filter: 'highpass', freq: 4200, gain: 0.025, attack: 0.02, dur: 0.20 });
    },

    // ===== 自补 13 种（UI / 状态反馈，总 26 种） =====

    // UI 按钮轻点
    button: function (t) {
      tone({ t: t, type: 'sine', freq: 660, gain: 0.055, dur: 0.05 });
      noise({ t: t, filter: 'highpass', freq: 4500, gain: 0.02, attack: 0.001, dur: 0.035 });
    },

    // 选中卡牌：清脆 tick
    select: function (t) {
      tone({ t: t, type: 'triangle', freq: 880, gain: 0.05, dur: 0.055 });
      noise({ t: t, filter: 'bandpass', freq: 2600, q: 2, gain: 0.025, attack: 0.001, dur: 0.04 });
    },

    // 洗牌：连续纸张摩擦
    shuffle: function (t) {
      for (var i = 0; i < 5; i++) {
        noise({ t: t + i * 0.045, filter: 'bandpass', freq: 1900 + i * 180, sweepTo: 900, q: 1.1, gain: 0.055, attack: 0.004, dur: 0.07 });
      }
      tone({ t: t + 0.18, type: 'triangle', freq: 240, slideTo: 160, slideDur: 0.06, gain: 0.04, dur: 0.08 });
    },

    // 角色死亡：低沉长下行 + 闷击（区别于受伤的短促）
    death: function (t) {
      tone({ t: t, type: 'sine', freq: 240, slideTo: 60, slideDur: 0.48, gain: 0.20, attack: 0.01, dur: 0.52 });
      tone({ t: t, type: 'triangle', freq: 160, slideTo: 48, slideDur: 0.42, gain: 0.07, dur: 0.46 });
      noise({ t: t, filter: 'lowpass', freq: 900, sweepTo: 180, gain: 0.10, attack: 0.003, dur: 0.30 });
    },

    // 酒：瓶口咕咚，低沉气泡感
    wine: function (t) {
      tone({ t: t, type: 'sine', freq: 320, slideTo: 170, slideDur: 0.14, gain: 0.09, dur: 0.18 });
      tone({ t: t + 0.11, type: 'sine', freq: 260, slideTo: 150, slideDur: 0.12, gain: 0.07, dur: 0.16 });
      noise({ t: t, filter: 'lowpass', freq: 700, gain: 0.035, attack: 0.01, dur: 0.26 });
    },

    // 弃牌：纸页飘落
    discard: function (t) {
      noise({ t: t, filter: 'bandpass', freq: 1500, sweepTo: 420, q: 0.8, gain: 0.06, attack: 0.006, dur: 0.12 });
      tone({ t: t + 0.02, type: 'sine', freq: 300, slideTo: 190, slideDur: 0.09, gain: 0.02, dur: 0.11 });
    },

    // 无懈可击：锦囊抵消，金属弹开
    counter: function (t) {
      tone({ t: t, type: 'square', freq: 1500, slideTo: 700, slideDur: 0.10, gain: 0.06, dur: 0.13 });
      noise({ t: t, filter: 'highpass', freq: 3400, gain: 0.07, attack: 0.002, dur: 0.09 });
      tone({ t: t + 0.06, type: 'sine', freq: 2000, gain: 0.03, dur: 0.10 });
    },

    // 横置/锁定（乐不思蜀、兵粮寸断）：低闷封印感
    seal: function (t) {
      tone({ t: t, type: 'square', freq: 165, slideTo: 110, slideDur: 0.10, gain: 0.075, dur: 0.14 });
      noise({ t: t, filter: 'lowpass', freq: 600, sweepTo: 240, gain: 0.06, attack: 0.004, dur: 0.15 });
    },

    // 回复体力：比桃更轻更长的持续治愈音
    heal: function (t) {
      tone({ t: t, type: 'sine', freq: 659.25, gain: 0.07, attack: 0.04, dur: 0.38 });
      tone({ t: t + 0.05, type: 'sine', freq: 987.77, gain: 0.045, attack: 0.05, dur: 0.36 });
      noise({ t: t, filter: 'highpass', freq: 5500, gain: 0.012, attack: 0.08, dur: 0.30 });
    },

    // 回合结束：低一度的收尾木鱼
    turnEnd: function (t) {
      tone({ t: t, type: 'triangle', freq: 240, slideTo: 165, slideDur: 0.07, gain: 0.09, dur: 0.12 });
      noise({ t: t, filter: 'bandpass', freq: 700, q: 1.3, gain: 0.045, attack: 0.002, dur: 0.08 });
    },

    // 开局准备：两音提示
    ready: function (t) {
      tone({ t: t, type: 'triangle', freq: 392, gain: 0.085, dur: 0.16 });
      tone({ t: t + 0.12, type: 'triangle', freq: 587.33, gain: 0.09, dur: 0.22 });
      noise({ t: t + 0.12, filter: 'highpass', freq: 4800, gain: 0.025, attack: 0.01, dur: 0.16 });
    },

    // 非法操作：低沉双短蜂鸣
    error: function (t) {
      tone({ t: t, type: 'square', freq: 145, gain: 0.07, dur: 0.075 });
      tone({ t: t + 0.10, type: 'square', freq: 130, gain: 0.065, dur: 0.08 });
      noise({ t: t, filter: 'lowpass', freq: 500, gain: 0.025, attack: 0.003, dur: 0.16 });
    },

    // 拖拽落点：极短的定位提示
    tap: function (t) {
      tone({ t: t, type: 'sine', freq: 500, gain: 0.045, dur: 0.045 });
      noise({ t: t, filter: 'bandpass', freq: 2000, q: 2.5, gain: 0.018, attack: 0.001, dur: 0.03 });
    },

    // 金币到账：极轻金属双响
    coin: function (t) {
      tone({ t: t, type: 'sine', freq: 1320, gain: 0.055, dur: 0.12 });
      tone({ t: t + 0.055, type: 'sine', freq: 1760, gain: 0.04, dur: 0.18 });
      noise({ t: t, filter: 'highpass', freq: 4200, gain: 0.014, attack: 0.002, dur: 0.06 });
    },

    // 开包：包纸撕裂 + 金光上扫（独立音效，不复用普通 UI 音）
    packTear: function (t) {
      noise({ t: t, filter: 'bandpass', freq: 900, sweepTo: 4200, sweepDur: 0.28, q: 1.1, gain: 0.13, attack: 0.012, dur: 0.34 });
      tone({ t: t + 0.16, type: 'triangle', freq: 660, slideTo: 1320, slideDur: 0.28, gain: 0.065, attack: 0.02, dur: 0.34 });
      tone({ t: t + 0.30, type: 'sine', freq: 2093, gain: 0.035, dur: 0.42 });
    },

    // 卡面装备：落点金光一闪
    equipFace: function (t) {
      tone({ t: t, type: 'triangle', freq: 784, slideTo: 1175, slideDur: 0.10, gain: 0.06, dur: 0.16 });
      tone({ t: t + 0.08, type: 'sine', freq: 1568, gain: 0.045, dur: 0.24 });
      noise({ t: t + 0.08, filter: 'highpass', freq: 5200, gain: 0.018, attack: 0.002, dur: 0.09 });
    },

    // 开包别名（商城 UI 调用名）
    pack_open: function (t) { RECIPES.packTear(t); },

    // 成就达成：铜铃上行四音
    achievement: function (t) {
      var notes = [392, 523.25, 659.25, 1046.5];
      for (var i = 0; i < notes.length; i++) {
        tone({ t: t + i * 0.075, type: 'triangle', freq: notes[i], gain: 0.075, attack: 0.008, dur: 0.28 });
      }
      noise({ t: t + 0.24, filter: 'highpass', freq: 5600, gain: 0.022, attack: 0.02, dur: 0.30 });
    }
  };

  // ------------------------------------------------------------------
  // BGM：五声音阶程序化 pad / 琶音，前瞻式循环调度
  // ------------------------------------------------------------------
  var BGM = {
    // 主菜单：稀疏五声 pad，缓慢呼吸
    menu: {
      step: 0.55, wave: 'sine', gain: 0.045, pad: true, bass: 130.81,
      notes: [261.63, 392.00, 329.63, 440.00, 293.66, 392.00]
    },
    // 对局中：平稳推进的五声琶音 + 每四拍低音
    play: {
      step: 0.28, wave: 'triangle', gain: 0.038, pad: false, bass: 130.81,
      notes: [261.63, 329.63, 392.00, 523.25, 392.00, 329.63, 293.66, 349.23]
    },
    // 胜利：明亮大调快速琶音
    win: {
      step: 0.16, wave: 'triangle', gain: 0.050, pad: false, bass: 261.63,
      notes: [523.25, 659.25, 783.99, 1046.50, 783.99, 659.25, 587.33, 783.99]
    },
    // 失败：低沉小调缓行
    lose: {
      step: 0.40, wave: 'sine', gain: 0.042, pad: false, bass: 110.00,
      notes: [220.00, 261.63, 329.63, 261.63, 196.00, 246.94]
    }
  };

  function bgmStep(t, step, cfg) {
    var f = cfg.notes[step % cfg.notes.length];
    var isPad = !!cfg.pad;
    tone({
      t: t, type: cfg.wave || 'sine', freq: f, gain: cfg.gain,
      attack: isPad ? cfg.step * 0.7 : 0.012,
      dur: isPad ? cfg.step * 2.0 : cfg.step * 0.85,
      bus: bgmBus
    });
    if (cfg.bass && step % 4 === 0) {
      tone({
        t: t, type: 'sine', freq: cfg.bass, gain: cfg.gain * 0.75,
        attack: 0.05, dur: cfg.step * 3.5, bus: bgmBus
      });
    }
    if (!isPad && step % 8 === 6) {
      noise({
        t: t, filter: 'highpass', freq: 6000, gain: 0.006,
        attack: 0.005, dur: cfg.step * 0.5, bus: bgmBus
      });
    }
  }

  function tickScheduler() {
    if (!ctx || bgmState.kind === 'none') return;
    var cfg = BGM[bgmState.kind];
    if (!cfg) return;
    try {
      var horizon = ctx.currentTime + LOOKAHEAD;
      var guard = 0;
      while (bgmState.nextTime < horizon && guard < 16) {
        bgmStep(bgmState.nextTime, bgmState.step, cfg);
        bgmState.nextTime += cfg.step;
        bgmState.step++;
        guard++;
      }
    } catch (e) {}
  }

  function clearBgmTimer() {
    if (bgmState.timer !== null) {
      try { clearInterval(bgmState.timer); } catch (e) {}
      bgmState.timer = null;
    }
  }

  function stopBgm() {
    clearBgmTimer();
    bgmState.kind = 'none';
    bgmState.step = 0;
    if (ctx && bgmBus) {
      try {
        var t = ctx.currentTime;
        bgmBus.gain.cancelScheduledValues(t);
        bgmBus.gain.setValueAtTime(Math.max(bgmBus.gain.value, 0.0001), t);
        bgmBus.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      } catch (e) {}
    }
  }

  function startBgm(kind) {
    var cfg = BGM[kind];
    if (!cfg || !ctx || !bgmBus) return;
    clearBgmTimer();
    bgmState.kind = kind;
    bgmState.step = 0;
    bgmState.nextTime = ctx.currentTime + 0.06;
    try {
      var t = ctx.currentTime;
      bgmBus.gain.cancelScheduledValues(t);
      bgmBus.gain.setValueAtTime(0.0001, t);
      bgmBus.gain.exponentialRampToValueAtTime(1, t + 0.5);
    } catch (e) {}
    tickScheduler();
    bgmState.timer = setInterval(tickScheduler, 60);
  }

  // ------------------------------------------------------------------
  // 图构建 / 解锁 / 公共 API
  // ------------------------------------------------------------------

  function buildGraph() {
    try {
      master = ctx.createGain();
      master.gain.value = enabled ? MASTER_GAIN : 0.0001;
      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.9;
      bgmBus = ctx.createGain();
      bgmBus.gain.value = 0.0001;

      sfxBus.connect(master);
      bgmBus.connect(master);

      // 压缩器兜底，防止同帧多音叠加削波；老 WebView 缺失时直连
      if (typeof ctx.createDynamicsCompressor === 'function') {
        comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 12;
        comp.ratio.value = 4;
        comp.attack.value = 0.003;
        comp.release.value = 0.2;
        master.connect(comp);
        comp.connect(ctx.destination);
      } else {
        master.connect(ctx.destination);
      }
      noiseBuffer = makeNoiseBuffer();
    } catch (e) {
      master = sfxBus = bgmBus = comp = null;
    }
  }

  function ready() {
    return !!(enabled && ctx && unlocked && ctx.state === 'running');
  }

  function afterUnlock() {
    unlocked = true;
    if (bgmWanted !== 'none' && bgmState.kind !== bgmWanted && ready()) {
      startBgm(bgmWanted);
    }
  }

  /** 首次用户交互（touchstart / click）后调用；幂等，可重复调用。 */
  function arm() {
    if (!AudioCtx) return false;
    try {
      if (!ctx) {
        ctx = new AudioCtx();
        buildGraph();
      }
      if (!ctx || !master) return false;
      if (ctx.state !== 'running' && typeof ctx.resume === 'function') {
        var p = ctx.resume();
        if (p && typeof p.then === 'function') {
          p.then(afterUnlock, function () {});
          return false;
        }
      }
      afterUnlock();
      return true;
    } catch (e) {
      return false;
    }
  }

  /** 总开关：静音主总线并停掉 BGM 调度；重新开启时恢复期望的场景。 */
  function setEnabled(v) {
    enabled = !!v;
    if (!ctx || !master) return;
    try {
      var t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(enabled ? MASTER_GAIN : 0.0001, t + 0.06);
    } catch (e) {}
    if (!enabled) {
      stopBgm();
    } else if (bgmWanted !== 'none' && bgmState.kind !== bgmWanted && ready()) {
      startBgm(bgmWanted);
    }
  }

  /** 触发音效。未知 kind / 未解锁 / 无音频环境一律静默返回，绝不抛错。 */
  function sfx(kind) {
    if (!ready()) return;
    var recipe = RECIPES[kind];
    if (typeof recipe !== 'function') return;
    try {
      recipe(ctx.currentTime + 0.001);
    } catch (e) {}
  }

  /** 切换 BGM 场景：menu / play / win / lose / none。可在 arm() 之前调用，解锁后自动生效。 */
  function bgm(kind) {
    var k = (typeof kind === 'string' && kind) ? kind : 'none';
    if (k !== 'none' && !BGM[k]) return;
    bgmWanted = k;
    if (k === 'none') {
      stopBgm();
      return;
    }
    if (!ready()) return;
    if (bgmState.kind === k && bgmState.timer !== null) return;
    startBgm(k);
  }

  var SFX = {
    arm: arm,
    setEnabled: setEnabled,
    sfx: sfx,
    bgm: bgm,
    // 便于测试 / 工具自检；不是玩法 API
    kinds: Object.keys(RECIPES),
    bgmKinds: Object.keys(BGM)
  };

  if (root) root.SFX = SFX;
  if (typeof module !== 'undefined' && module && typeof module.exports !== 'undefined') {
    module.exports = SFX;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {}));
