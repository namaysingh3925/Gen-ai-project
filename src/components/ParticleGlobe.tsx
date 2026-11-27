"use client";

import { useEffect, useRef } from "react";

/**
 * Hero globe, rendered with WebGL after motion.dev's: a hollow sphere of fine gold particles with
 * a bright limb, a thick band of particles orbiting through it (spraying past the left edge) and a
 * halo of dust. Every few seconds the band's particles leave their orbit and regroup into text in
 * the middle of the globe ({#}, README.md, API.md, CHANGELOG), then fall back into the band.
 * A small share of particles are code and markdown characters. While documents are generated
 * the band spins faster and particles turn highlighter yellow in proportion to `progress`.
 */

const CODE_TOKENS = ["{", "}", "</>", "=>", "()", ";", "//", "[]", "fn", "&&", "0", "1"];
const MD_TOKENS = ["#", "##", "-", "*", ">", "`", "[x]", "md"];
const TOKENS = [...CODE_TOKENS, ...MD_TOKENS];
const WORDS = ["{#}", "README.md", "API.md", "CHANGELOG"];

const BAND_HOLD = 6.5; // seconds as a band before regrouping
const TEXT_HOLD = 5; // seconds as text
const MORPH_RATE = 1 / 1.9; // morph progress per second

const VERT = `
precision highp float;
attribute vec3 a_pos;
attribute vec4 a_data;   // kind (0 shell, 1 band, 2 dust), s1, s2, glyph index (-1 = dot)
attribute vec3 a_target; // band particles: where they sit when the band becomes text
uniform float u_time;
uniform float u_flow;
uniform float u_written;
uniform float u_morph;
uniform mat3 u_spin;
uniform mat3 u_view;
uniform vec2 u_res;
uniform vec2 u_center;
uniform float u_radius;
uniform vec2 u_pointer;
uniform float u_dpr;
uniform float u_mdStart;
uniform float u_mdCount;
varying vec3 v_color;
varying float v_alpha;
varying float v_glyph;

vec3 palette(float t) {
  vec3 c0 = vec3(1.00, 0.95, 0.76);
  vec3 c1 = vec3(0.99, 0.80, 0.33);
  vec3 c2 = vec3(0.90, 0.49, 0.17);
  vec3 c3 = vec3(0.52, 0.19, 0.08);
  t = clamp(t, 0.0, 1.0);
  if (t < 0.34) return mix(c0, c1, t / 0.34);
  if (t < 0.68) return mix(c1, c2, (t - 0.34) / 0.34);
  return mix(c2, c3, (t - 0.68) / 0.32);
}

void main() {
  float kind = a_data.x;
  float s1 = a_data.y;
  float s2 = a_data.z;
  float glyph = a_data.w;
  vec3 p;
  float size;
  float alpha;
  float bright = 1.0;
  float textness = 0.0;

  if (kind < 0.5) {
    // Shell: a thin spherical skin with a slow ripple running through it.
    float ripple = 0.006 * sin(a_pos.y * 9.0 + u_time * 0.9 + s1 * 6.2831);
    p = u_spin * (a_pos * (1.0 + ripple));
    float facing = smoothstep(-0.8, 0.95, p.z);
    // Limb glow: the face stays dark and sparse, the silhouette is bright.
    float rim = pow(1.0 - abs(p.z), 3.0);
    alpha = 0.03 + 0.15 * facing + rim * 1.25;
    size = mix(0.8, 1.5, s2) * (1.0 + 0.4 * rim);
  } else if (kind < 1.5) {
    // Band: a thin, slightly tilted disc through the globe, seen almost edge-on so it reads as a
    // thick stripe. Particles orbit (inner ones faster) and spray out past the left edge.
    float r0 = a_pos.z;
    float th = a_pos.x + u_flow * (0.35 + 0.7 * s2) / (0.35 + r0);
    float left = clamp(-sin(th), 0.0, 1.0);
    float r = r0 + s1 * s1 * s1 * 0.38 * left * left * smoothstep(0.75, 1.0, r0);
    float w = a_pos.y + 0.018 * sin(th * 4.0 + u_time * 1.1 + s1 * 6.2831);
    vec3 bandP = u_view * vec3(sin(th) * r, w, cos(th) * r);
    float twinkle = 0.75 + 0.25 * sin(u_time * (1.1 + 2.2 * s1) + s2 * 50.0);
    // Brightest on the left and centre, fading toward the right.
    float side = mix(1.25, 0.45, smoothstep(-0.9, 1.05, bandP.x));
    float bandAlpha = (0.42 + 0.5 * smoothstep(-1.0, 1.0, bandP.z)) * twinkle * side;

    // Regroup into text: each particle leaves on its own schedule and swirls on the way.
    float m = clamp((u_morph - s1 * 0.32) / 0.68, 0.0, 1.0);
    m = m * m * (3.0 - 2.0 * m);
    vec3 tp = a_target;
    tp.xy += vec2(sin(u_time * 0.7 + s2 * 40.0), cos(u_time * 0.6 + s1 * 40.0)) * 0.005;
    float swirl = sin(m * 3.14159);
    vec3 off = vec3(cos(s2 * 6.2831 + u_time * 0.8), sin(s2 * 6.2831 + u_time * 0.8), 0.0) * swirl * 0.2;
    p = mix(bandP, tp, m) + off;
    alpha = mix(bandAlpha, 0.8 * twinkle, m);
    size = mix(mix(0.85, 1.75, s1), mix(1.0, 1.9, s1), m);
    bright = 1.25 + m * 0.2;
    textness = m;
  } else {
    // Dust: a halo drifting outward from the globe, fading in and out, then looping.
    float life = fract(u_time * (0.012 + 0.028 * s1) + s2);
    p = u_view * (a_pos * (1.0 + life * 0.5));
    alpha = sin(life * 3.14159) * 0.55;
    size = mix(0.8, 1.6, s2);
  }

  float persp = 1.0 / (1.0 - p.z * 0.28);
  vec2 sp = u_center + vec2(p.x, -p.y) * u_radius * persp;

  // The cursor parts the particles in front of it.
  vec2 d = sp - u_pointer;
  float dist = length(d);
  float push = smoothstep(95.0, 0.0, dist) * step(-0.25, p.z);
  if (dist > 0.001) sp += d / dist * push * 24.0;
  alpha += push * 0.2;

  // Pale gold at the top left, rust at the bottom right; the band and text run warmer and brighter.
  float g = ((sp.x - u_center.x) + (sp.y - u_center.y)) / (2.5 * u_radius) + 0.5;
  vec3 col = palette(g);
  if (kind > 0.5 && kind < 1.5) col = mix(col, vec3(1.0, 0.86, 0.45), 0.5 + 0.3 * textness);

  // Progress: "written" particles turn highlighter yellow, code glyphs become markdown glyphs.
  float written = (kind < 1.5 && s2 < u_written) ? 1.0 : 0.0;
  col = mix(col, vec3(1.0, 0.88, 0.29), written * 0.85);
  bright += written * 0.25;
  if (written > 0.5 && glyph >= 0.0 && glyph < u_mdStart) glyph = u_mdStart + mod(glyph, u_mdCount);
  if (textness > 0.5) glyph = -1.0; // glyphs would blur the text shapes

  if (glyph >= 0.0) {
    size = 7.0 + 3.0 * s1;
    alpha *= 0.75;
  }

  v_glyph = glyph;
  v_color = col * bright;
  v_alpha = clamp(alpha, 0.0, 1.0);
  gl_PointSize = size * persp * u_dpr;
  vec2 clip = sp / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
uniform sampler2D u_atlas;
uniform float u_cells;
varying vec3 v_color;
varying float v_alpha;
varying float v_glyph;

void main() {
  float a;
  if (v_glyph < 0.0) {
    float d = length(gl_PointCoord - 0.5);
    a = smoothstep(0.5, 0.08, d);
  } else {
    a = texture2D(u_atlas, vec2((v_glyph + gl_PointCoord.x) / u_cells, gl_PointCoord.y)).a;
  }
  a *= v_alpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(v_color * a, a);
}
`;

/* ---------------------------------- particles ---------------------------------- */

function prng(seed: number) {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const gauss = () => {
    let u = 0;
    for (let i = 0; i < 4; i++) u += rand();
    return (u - 2) / 0.577;
  };
  return { rand, gauss };
}

interface Particles {
  data: Float32Array;
  shellN: number;
  bandN: number;
  count: number;
}

function makeParticles(small: boolean): Particles {
  const { rand, gauss } = prng(11);
  const shellN = small ? 8000 : 16000;
  const bandN = small ? 4500 : 9000;
  const dustN = small ? 1000 : 2200;
  const count = shellN + bandN + dustN;
  const data = new Float32Array(count * 7);
  let o = 0;
  const push = (x: number, y: number, z: number, kind: number, s1: number, s2: number, glyph: number) => {
    data.set([x, y, z, kind, s1, s2, glyph], o);
    o += 7;
  };
  const codeGlyph = () => Math.floor(rand() * CODE_TOKENS.length);
  const mdGlyph = () => CODE_TOKENS.length + Math.floor(rand() * MD_TOKENS.length);

  // Shell: jittered Fibonacci lattice with a little thickness, so the limb reads as a dense band.
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < shellN; i++) {
    const y = 1 - ((i + 0.5) / shellN) * 2;
    const r = Math.sqrt(1 - y * y);
    const t = golden * i + (rand() - 0.5) * 0.6;
    const k = 1 + gauss() * 0.012;
    push(Math.cos(t) * r * k, y * k, Math.sin(t) * r * k, 0, rand(), rand(), rand() < 0.014 ? codeGlyph() : -1);
  }
  // Band: angle, thickness offset, radius within the disc (weighted toward the outer part).
  for (let i = 0; i < bandN; i++) {
    const across = Math.max(-0.2, Math.min(0.2, gauss() * (rand() < 0.85 ? 0.035 : 0.075)));
    const radius = Math.min(1.04, Math.pow(rand(), 0.42) * 1.02 + gauss() * 0.015);
    push(rand() * Math.PI * 2, across, radius, 1, rand(), rand(), rand() < 0.045 ? mdGlyph() : -1);
  }
  // Dust: a halo all round, with extra drifting off the upper right.
  for (let i = 0; i < dustN; i++) {
    let x = gauss();
    let y = gauss();
    const z = gauss();
    if (rand() < 0.4) {
      x += 1.4;
      y += 1.1;
    }
    const len = Math.hypot(x, y, z) || 1;
    const rad = 1.03 + rand() * rand() * 0.45;
    push((x / len) * rad, (y / len) * rad, (z / len) * rad, 2, rand(), rand(), rand() < 0.05 ? (rand() < 0.5 ? codeGlyph() : mdGlyph()) : -1);
  }
  return { data, shellN, bandN, count };
}

/** Sample a word's filled pixels into `n` target positions in globe units (view space). */
function textTargets(word: string, n: number, family: string, seed: number): Float32Array {
  const W = 640;
  const H = 200;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  let px = 150;
  g.font = `700 ${px}px ${family}`;
  px = Math.min(px, (px * W * 0.92) / g.measureText(word).width);
  g.font = `700 ${px}px ${family}`;
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(word, W / 2, H / 2 + px * 0.04);
  const img = g.getImageData(0, 0, W, H).data;
  const pts: number[] = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (img[(y * W + x) * 4 + 3] > 140) pts.push(x, y);

  const out = new Float32Array(n * 3);
  if (!pts.length) return out;
  const { rand, gauss } = prng(seed);
  const span = 1.3; // text width in globe radii
  for (let i = 0; i < n; i++) {
    const j = Math.floor(rand() * (pts.length / 2)) * 2;
    // Most particles sit on the letters; a few hang around them as a soft glow.
    const loose = rand() < 0.12 ? 0.05 : 0.004;
    out[i * 3] = (pts[j] / W - 0.5) * span + gauss() * loose;
    out[i * 3 + 1] = -(pts[j + 1] / H - 0.5) * span * (H / W) + gauss() * loose;
    out[i * 3 + 2] = 0.42 + gauss() * 0.03;
  }
  return out;
}

/* ----------------------------------- matrices ----------------------------------- */

type M3 = number[]; // row-major 3x3
const mul = (a: M3, b: M3): M3 => {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
};
const rx = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const ry = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rz = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
const columnMajor = (m: M3) => new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);

function buildAtlas(cell: number, family: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = cell * TOKENS.length;
  c.height = cell;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  TOKENS.forEach((t, i) => {
    const px = t.length === 1 ? cell * 0.62 : t.length === 2 ? cell * 0.44 : cell * 0.32;
    g.font = `600 ${px}px ${family}`;
    g.fillText(t, i * cell + cell / 2, cell / 2 + cell * 0.03);
  });
  return c;
}

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
  return s;
}

interface Props {
  /** 0..1: share of the globe already "written" as documentation. */
  progress?: number;
  /** Speed everything up while work is happening. */
  busy?: boolean;
  className?: string;
}

export function ParticleGlobe({ progress = 0, busy = false, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ progress, busy });
  const redraw = useRef<(() => void) | null>(null);

  useEffect(() => {
    live.current = { progress, busy };
    redraw.current?.();
  }, [progress, busy]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: true, alpha: true });
    if (!gl) {
      canvas.style.background = "radial-gradient(circle at 50% 47%, transparent 33%, rgb(255 200 80 / 0.2) 36%, transparent 41%)";
      return;
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    let program: WebGLProgram;
    try {
      program = gl.createProgram()!;
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link error");
    } catch (e) {
      console.error("[globe]", e);
      return;
    }
    gl.useProgram(program);

    const parts = makeParticles(window.innerWidth < 640);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, parts.data, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "a_pos");
    const aData = gl.getAttribLocation(program, "a_data");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(aData);
    gl.vertexAttribPointer(aData, 4, gl.FLOAT, false, 28, 12);

    const targetBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, targetBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(parts.count * 3), gl.DYNAMIC_DRAW);
    const aTarget = gl.getAttribLocation(program, "a_target");
    gl.enableVertexAttribArray(aTarget);
    gl.vertexAttribPointer(aTarget, 3, gl.FLOAT, false, 12, 0);

    const u = (name: string) => gl.getUniformLocation(program, name);
    const U = {
      time: u("u_time"),
      flow: u("u_flow"),
      written: u("u_written"),
      morph: u("u_morph"),
      spin: u("u_spin"),
      view: u("u_view"),
      res: u("u_res"),
      center: u("u_center"),
      radius: u("u_radius"),
      pointer: u("u_pointer"),
      dpr: u("u_dpr"),
      mdStart: u("u_mdStart"),
      mdCount: u("u_mdCount"),
      atlas: u("u_atlas"),
      cells: u("u_cells"),
    };
    gl.uniform1f(U.dpr, dpr);
    gl.uniform1f(U.mdStart, CODE_TOKENS.length);
    gl.uniform1f(U.mdCount, MD_TOKENS.length);
    gl.uniform1f(U.cells, TOKENS.length);
    gl.uniform1i(U.atlas, 0);

    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const family = () => getComputedStyle(document.documentElement).getPropertyValue("--font-martian").trim() || "ui-monospace, monospace";
    const uploadAtlas = () => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildAtlas(64, family()));
    };
    uploadAtlas();

    const setWord = (i: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, targetBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, parts.shellN * 12, textTargets(WORDS[i], parts.bandN, family(), 101 + i));
    };

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE); // additive: overlapping particles glow

    let w = 0;
    let h = 0;
    let time = reduce ? 6 : 0;
    let flow = reduce ? 1.2 : 0;
    let rotY = 0.4;
    let written = live.current.progress;
    let morph = 0;
    let showingText = false;
    let phaseT = BAND_HOLD - 3; // first regroup about 3 s after load
    let word = 0;
    let yaw = 0;
    let yawTarget = 0;
    let pitch = 0;
    let pitchTarget = 0;
    let pointer = { x: -9999, y: -9999 };
    let last = performance.now();
    let raf = 0;
    let onScreen = true;
    let disposed = false;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const draw = () => {
      if (!w) return;
      const radius = Math.min(h * 0.4, w * 0.4);
      const spin = mul(rz(-0.07 + yaw * 0.15), mul(rx(-0.22 + pitch), ry(rotY + yaw)));
      const view = mul(rz(-0.07 + yaw * 0.15), rx(0.19 + pitch * 0.6));
      gl.uniform1f(U.time, time);
      gl.uniform1f(U.flow, flow);
      gl.uniform1f(U.written, written);
      gl.uniform1f(U.morph, morph);
      gl.uniformMatrix3fv(U.spin, false, columnMajor(spin));
      gl.uniformMatrix3fv(U.view, false, columnMajor(view));
      gl.uniform2f(U.res, w, h);
      gl.uniform2f(U.center, w / 2, h * 0.47);
      gl.uniform1f(U.radius, radius);
      gl.uniform2f(U.pointer, pointer.x, pointer.y);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, parts.count);
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { busy: b, progress: target } = live.current;
      time += dt;
      flow += dt * (b ? 0.95 : 0.16);
      rotY += dt * (b ? 0.45 : 0.07);
      written += (target - written) * Math.min(1, dt * 2);
      yaw += (yawTarget - yaw) * Math.min(1, dt * 2.5);
      pitch += (pitchTarget - pitch) * Math.min(1, dt * 2.5);

      // Band <-> text cycle. While generating, stay a band (it spins faster instead).
      phaseT += dt;
      if (b) {
        showingText = false;
        phaseT = 0;
      } else if (!showingText && phaseT > BAND_HOLD && morph <= 0) {
        setWord(word);
        showingText = true;
        phaseT = 0;
      } else if (showingText && phaseT > TEXT_HOLD) {
        showingText = false;
        phaseT = 0;
        word = (word + 1) % WORDS.length;
      }
      morph = Math.max(0, Math.min(1, morph + (showingText ? 1 : -1) * MORPH_RATE * dt));

      draw();
      if (onScreen && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (reduce || raf || disposed) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    redraw.current = () => {
      if (!reduce) return;
      written = live.current.progress;
      draw();
    };

    const onPointer = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
      yawTarget = ((e.clientX - (r.left + r.width / 2)) / window.innerWidth) * 0.5;
      pitchTarget = ((e.clientY - (r.top + r.height / 2)) / window.innerHeight) * 0.3;
    };
    const onLeave = () => {
      pointer = { x: -9999, y: -9999 };
    };
    const onVisibility = () => (document.hidden ? undefined : start());

    const ro = new ResizeObserver(() => {
      resize();
      draw();
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      if (onScreen) start();
    });
    io.observe(canvas);

    resize();
    draw();
    document.fonts?.load(`700 32px ${family()}`).then(() => {
      if (disposed) return;
      uploadAtlas();
      draw();
    });

    if (!reduce) {
      window.addEventListener("pointermove", onPointer, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
      document.addEventListener("visibilitychange", onVisibility);
      start();
    }

    return () => {
      disposed = true;
      redraw.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      gl.deleteBuffer(buf);
      gl.deleteBuffer(targetBuf);
      gl.deleteTexture(tex);
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className={className} />;
}
