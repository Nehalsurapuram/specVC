/**
 * The landing hero's 3D rover: procedural meshes (rounded boxes, ellipsoids,
 * cylinders) drawn with plain WebGL, no dependencies and no network assets.
 * When WebGL is unavailable the same meshes go through a small CPU triangle
 * rasterizer with a depth buffer, so the page never shows a flat picture.
 *
 * Interaction: drag or arrow keys orbit the camera, scrolling turns the rover,
 * a click makes it hop and spin. The eyes follow the pointer and blink, the
 * wheels roll with the orbit, the antenna light pulses. Rendering stops while
 * the canvas is off screen or the tab is hidden, and the idle motion is off
 * under prefers-reduced-motion.
 */

type Vec3 = [number, number, number]
type Mat4 = number[]
type Vertex = [Vec3, Vec3]
type Mesh = { data: Float32Array; count: number; buffer: WebGLBuffer | null }
/** "body" parts bob and hop, "eye" parts also blink and look, wheel parts (index) roll. */
type Group = "body" | "eye" | "orb" | "shadow" | number
type Part = { mesh: Mesh; color: Vec3; local: Mat4; shine: number; unlit: number; opacity: number; group: Group }

const VERTEX_SHADER = `
attribute vec3 pos;
attribute vec3 normal;
uniform mat4 model, view, projection;
varying vec3 vN, vP;
void main() {
  vec4 p = model * vec4(pos, 1.0);
  vP = p.xyz;
  vN = mat3(model) * normal;
  gl_Position = projection * view * p;
}`

const FRAGMENT_SHADER = `
precision mediump float;
varying vec3 vN, vP;
uniform vec3 base, camera;
uniform float shine, unlit, opacity;
void main() {
  vec3 n = normalize(vN);
  vec3 l = normalize(vec3(-3.0, 7.0, 5.0));
  vec3 r = normalize(vec3(4.0, 3.0, -5.0));
  vec3 v = normalize(camera - vP);
  float d = max(dot(n, l), 0.0);
  float rim = max(dot(n, r), 0.0);
  float sp = pow(max(dot(n, normalize(l + v)), 0.0), shine);
  vec3 c = base * (0.48 + 0.59 * d + 0.19 * rim) + vec3(1.0, 0.92, 0.68) * sp * 0.27;
  gl_FragColor = vec4(mix(c, base, unlit), opacity);
}`

// Column-major 4x4 matrices, as WebGL expects.
const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const translate = (x: number, y: number, z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
const scale = (x: number, y: number, z: number): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]
const rotateX = (a: number): Mat4 => [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]
const rotateZ = (a: number): Mat4 => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let column = 0; column < 4; column++)
    for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k]
  return out
}
const chain = (...matrices: Mat4[]): Mat4 => matrices.reduce((acc, m) => multiply(acc, m))

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / length, a[1] / length, a[2] / length]
}

function lookAt(eye: Vec3, target: Vec3): Mat4 {
  const z = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]])
  const x = normalize(cross([0, 1, 0], z))
  const y = cross(z, x)
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]
}
const orthographic = (width: number, height: number): Mat4 => [2 / width, 0, 0, 0, 0, 2 / height, 0, 0, 0, 0, -2 / 99.9, 0, 0, 0, -100.1 / 99.9, 1]

const hex = (value: string): Vec3 => [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as Vec3

const COLORS = {
  yellow: "f8bc32",
  light: "ffd04b",
  gold: "d58a16",
  dark: "232420",
  black: "141717",
  cream: "fff4ba",
  rubber: "272925",
  tread: "333530",
  hub: "494b42",
  hubInner: "20221e",
  bolt: "8a8a74",
  panel: "44463c",
  tail: "ad4930",
  shadow: "91601c",
} as const

const LIGHT = normalize([-3, 7, 5])
const RIM = normalize([4, 3, -5])
const WHEEL_Y = 0.64

export function mountRover(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false })
  const ctx = gl ? null : canvas.getContext("2d")
  if (!gl && !ctx) throw new Error("No graphics context")

  let program: WebGLProgram | null = null
  let aPos = -1
  let aNormal = -1
  const uniforms: Record<string, WebGLUniformLocation | null> = {}
  if (gl) {
    const compile = (kind: number, source: string) => {
      const shader = gl.createShader(kind)
      if (!shader) throw new Error("Could not create a shader")
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "Shader compile failed")
      return shader
    }
    program = gl.createProgram()
    if (!program) throw new Error("Could not create a program")
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Program link failed")
    gl.useProgram(program)
    aPos = gl.getAttribLocation(program, "pos")
    aNormal = gl.getAttribLocation(program, "normal")
    for (const name of ["model", "view", "projection", "camera", "base", "shine", "unlit", "opacity"]) uniforms[name] = gl.getUniformLocation(program, name)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
  } else {
    canvas.dataset.renderer = "software"
  }

  // ---- Meshes ------------------------------------------------------------
  const meshes: Mesh[] = []
  function toMesh(vertices: number[]): Mesh {
    const data = new Float32Array(vertices)
    let buffer: WebGLBuffer | null = null
    if (gl) {
      buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    }
    const mesh = { data, count: vertices.length / 6, buffer }
    meshes.push(mesh)
    return mesh
  }
  const emit = (out: number[], a: Vertex, b: Vertex, c: Vertex) => {
    for (const v of [a, b, c]) out.push(...v[0], ...v[1])
  }

  function roundBox(w: number, h: number, d: number, r: number): Mesh {
    const half: Vec3 = [w / 2, h / 2, d / 2]
    const inner = half.map((x) => Math.max(0, x - r)) as Vec3
    const out: number[] = []
    const steps = Math.max(4, Math.min(12, Math.ceil(Math.max(w, h, d) * 3)))
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        const j = (axis + 1) % 3
        const k = (axis + 2) % 3
        const point = (s: number, t: number): Vertex => {
          const q: Vec3 = [0, 0, 0]
          q[axis] = sign * half[axis]
          q[j] = s * half[j]
          q[k] = t * half[k]
          const core = q.map((x, i) => Math.min(inner[i], Math.max(-inner[i], x))) as Vec3
          const n = normalize([q[0] - core[0], q[1] - core[1], q[2] - core[2]])
          return [[core[0] + r * n[0], core[1] + r * n[1], core[2] + r * n[2]], n]
        }
        for (let a = 0; a < steps; a++) {
          for (let b = 0; b < steps; b++) {
            const s = -1 + (2 * a) / steps
            const t = -1 + (2 * b) / steps
            const A = point(s, t)
            const B = point(s + 2 / steps, t)
            const C = point(s + 2 / steps, t + 2 / steps)
            const D = point(s, t + 2 / steps)
            if (sign > 0) {
              emit(out, A, B, C)
              emit(out, A, C, D)
            } else {
              emit(out, A, C, B)
              emit(out, A, D, C)
            }
          }
        }
      }
    }
    return toMesh(out)
  }

  function ellipsoid(x: number, y: number, z: number): Mesh {
    const out: number[] = []
    const point = (a: number, b: number): Vertex => {
      const q: Vec3 = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
      return [[q[0] * x, q[1] * y, q[2] * z], normalize([q[0] / x, q[1] / y, q[2] / z])]
    }
    const rings = 20
    const segments = 40
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segments; j++) {
        const a = (i * Math.PI) / rings
        const b = (j * Math.PI * 2) / segments
        const da = Math.PI / rings
        const db = (Math.PI * 2) / segments
        emit(out, point(a, b), point(a + da, b), point(a + da, b + db))
        emit(out, point(a, b), point(a + da, b + db), point(a, b + db))
      }
    }
    return toMesh(out)
  }

  function cylinder(r: number, h: number): Mesh {
    const out: number[] = []
    const sides = 48
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides
      const b = ((i + 1) * Math.PI * 2) / sides
      const pa: Vec3 = [Math.cos(a), 0, Math.sin(a)]
      const pb: Vec3 = [Math.cos(b), 0, Math.sin(b)]
      const A: Vertex = [[r * pa[0], -h / 2, r * pa[2]], pa]
      const B: Vertex = [[r * pb[0], -h / 2, r * pb[2]], pb]
      const C: Vertex = [[r * pb[0], h / 2, r * pb[2]], pb]
      const D: Vertex = [[r * pa[0], h / 2, r * pa[2]], pa]
      emit(out, A, B, C)
      emit(out, A, C, D)
      for (const s of [-1, 1]) {
        const n: Vec3 = [0, s, 0]
        emit(out, [[0, (s * h) / 2, 0], n], [[r * pa[0], (s * h) / 2, r * pa[2]], n], [[r * pb[0], (s * h) / 2, r * pb[2]], n])
      }
    }
    return toMesh(out)
  }

  // ---- The rover -----------------------------------------------------------
  const parts: Part[] = []
  const add = (mesh: Mesh, color: string, local: Mat4, options: Partial<Pick<Part, "shine" | "unlit" | "opacity" | "group">> = {}) =>
    parts.push({ mesh, color: hex(color), local, shine: options.shine ?? 32, unlit: options.unlit ?? 0, opacity: options.opacity ?? 1, group: options.group ?? "body" })
  const at = (x: number, y: number, z: number, rotation: Mat4 = identity()) => multiply(translate(x, y, z), rotation)

  // Soft layered contact shadow: flattened ellipsoids, drawn without depth writes.
  for (let i = 0; i < 8; i++) add(ellipsoid(2.43 - i * 0.12, 0.013, 2.22 - i * 0.11), COLORS.shadow, translate(0, -0.02 + i * 0.006, 0), { shine: 1, unlit: 1, opacity: 0.065, group: "shadow" })

  // Chassis, bumper and cabin.
  add(roundBox(2.9, 0.52, 3.28, 0.18), COLORS.dark, at(0, 0.68, 0))
  add(roundBox(2.98, 0.74, 3.35, 0.24), COLORS.yellow, at(0, 1.02, 0))
  add(roundBox(2.7, 0.28, 1.25, 0.12), COLORS.light, at(0, 1.47, 0.92))
  add(roundBox(3.02, 0.38, 0.44, 0.14), COLORS.light, at(0, 0.86, 1.69))
  add(roundBox(2.44, 0.14, 0.15, 0.055), COLORS.gold, at(0, 0.99, 1.94))
  add(roundBox(2.43, 1.36, 1.85, 0.32), COLORS.light, at(0, 1.9, -0.22, rotateX(-0.05)))
  add(roundBox(2.19, 0.94, 0.18, 0.22), COLORS.gold, at(0, 1.99, 0.71, rotateX(-0.05)))
  add(roundBox(2.03, 0.8, 0.18, 0.19), COLORS.black, at(0, 2.01, 0.8, rotateX(-0.05)), { shine: 70 })

  // Screen face: two eyes and a status bar.
  const eye = roundBox(0.31, 0.4, 0.07, 0.034)
  add(eye, COLORS.cream, translate(-0.49, 2.08, 1.022), { shine: 8, unlit: 1, group: "eye" })
  add(eye, COLORS.cream, translate(0.49, 2.08, 1.022), { shine: 8, unlit: 1, group: "eye" })
  add(roundBox(0.3, 0.075, 0.055, 0.026), "ffcd4b", translate(0, 1.82, 1.021), { shine: 10, unlit: 1 })

  // Side panels, arches, lights.
  for (const s of [-1, 1]) {
    add(roundBox(0.12, 0.64, 1.28, 0.052), COLORS.gold, at(s * 1.19, 1.93, -0.24))
    add(roundBox(0.1, 0.5, 1.12, 0.045), COLORS.panel, at(s * 1.24, 1.97, -0.24), { shine: 64 })
    add(roundBox(0.13, 0.09, 0.45, 0.038), COLORS.light, at(s * 1.29, 1.73, -0.24))
    add(roundBox(0.31, 0.27, 0.33, 0.13), COLORS.cream, at(s * 0.99, 1.23, 1.65), { shine: 18 })
    add(roundBox(0.22, 0.25, 0.1, 0.045), COLORS.tail, at(s * 1.15, 1.1, -1.69))
    for (const z of [-1.02, 1.02]) add(roundBox(0.48, 0.3, 1.32, 0.14), COLORS.light, at(s * 1.41, 1.16, z))
  }

  // Four wheels. Each part is placed relative to its axle, so the wheel can roll.
  const tire = cylinder(0.61, 0.52)
  const hub = cylinder(0.34, 0.09)
  const hubInner = cylinder(0.19, 0.1)
  const bolt = cylinder(0.045, 0.025)
  const tread = roundBox(0.55, 0.12, 0.18, 0.035)
  const wheels: Vec3[] = []
  for (const s of [-1, 1]) {
    for (const z of [-1.02, 1.02]) {
      const index = wheels.length
      wheels.push([s * 1.52, WHEEL_Y, z])
      const axle = rotateZ(Math.PI / 2)
      add(tire, COLORS.rubber, axle, { shine: 20, group: index })
      for (let a = 0; a < 20; a++) {
        const theta = (a * Math.PI) / 10
        add(tread, COLORS.tread, at(0, 0.56 * Math.cos(theta), 0.56 * Math.sin(theta), rotateX(theta)), { shine: 18, group: index })
      }
      add(hub, COLORS.hub, at(s * 0.29, 0, 0, axle), { group: index })
      add(hubInner, COLORS.hubInner, at(s * 0.35, 0, 0, axle), { group: index })
      for (let a = 0; a < 6; a++) {
        const theta = (a * Math.PI) / 3
        add(bolt, COLORS.bolt, at(s * 0.35, 0.255 * Math.cos(theta), 0.255 * Math.sin(theta), axle), { group: index })
      }
    }
  }

  // Roof, antenna and its light.
  add(roundBox(1.65, 0.14, 1.13, 0.065), COLORS.yellow, at(0, 2.59, -0.31))
  add(roundBox(0.82, 0.1, 0.68, 0.045), COLORS.dark, at(0, 2.67, -0.31))
  add(cylinder(0.09, 0.5), COLORS.dark, at(-0.62, 2.78, -0.73, rotateZ(-0.14)))
  add(ellipsoid(0.16, 0.16, 0.16), COLORS.light, translate(-0.65, 3.06, -0.73), { group: "orb" })
  add(roundBox(0.44, 0.17, 0.12, 0.05), COLORS.dark, at(0, 0.68, 1.97))

  // ---- State -----------------------------------------------------------------
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches
  let angle = 0.59
  let targetAngle = 0.59
  let elevation = 0.27
  let targetElevation = 0.27
  let roll = 0
  let lookX = 0
  let lookY = 0
  let targetLookX = 0
  let targetLookY = 0
  let hopStart = -Infinity
  let nextBlink = 2500
  let dragging = false
  let moved = 0
  let lastX = 0
  let lastY = 0
  let frame = 0
  let visible = true
  let alive = true
  let lastStamp = ""

  type Pose = { bob: number; hop: number; blink: number; lookX: number; lookY: number; roll: number; glow: number }

  /** World matrix of a part for the given pose. */
  function worldMatrix(part: Part, pose: Pose): Mat4 {
    if (part.group === "shadow") {
      const squash = 1 - Math.min(0.35, pose.hop * 0.5)
      return multiply(scale(squash, 1, squash), part.local)
    }
    const lift = translate(0, pose.bob + pose.hop, 0)
    if (typeof part.group === "number") {
      const [x, y, z] = wheels[part.group]
      return chain(translate(x, y + pose.hop, z), rotateX(pose.roll), part.local)
    }
    if (part.group === "eye") {
      const p = part.local
      return chain(lift, translate(p[12] + pose.lookX * 0.06, p[13] + pose.lookY * 0.05, p[14]), scale(1, pose.blink, 1))
    }
    return multiply(lift, part.local)
  }

  function camera(spin: number, scroll: number, aspect: number) {
    const a = angle + spin + scroll * 0.75
    const eye: Vec3 = [Math.sin(a) * 9, 1.38 + Math.sin(elevation) * 9, Math.cos(a) * 9]
    const height = Math.max(5.25, (aspect < 0.85 ? 6.4 : 5.55) / aspect)
    return { eye, view: lookAt(eye, [0, 1.73, 0]), width: height * aspect, height }
  }

  function scrollProgress() {
    if (reduceMotion) return 0
    const hero = canvas.closest("section")
    if (!hero) return 0
    return Math.round(Math.max(0, Math.min(1, -hero.getBoundingClientRect().top / hero.clientHeight)) * 50) / 50
  }

  // ---- WebGL path ----------------------------------------------------------
  function drawPart(context: WebGLRenderingContext, part: Part, matrix: Mat4, unlit = part.unlit, opacity = part.opacity) {
    context.bindBuffer(context.ARRAY_BUFFER, part.mesh.buffer)
    context.enableVertexAttribArray(aPos)
    context.vertexAttribPointer(aPos, 3, context.FLOAT, false, 24, 0)
    context.enableVertexAttribArray(aNormal)
    context.vertexAttribPointer(aNormal, 3, context.FLOAT, false, 24, 12)
    context.uniformMatrix4fv(uniforms.model, false, matrix)
    context.uniform3fv(uniforms.base, part.color)
    context.uniform1f(uniforms.shine, part.shine)
    context.uniform1f(uniforms.unlit, unlit)
    context.uniform1f(uniforms.opacity, opacity)
    context.drawArrays(context.TRIANGLES, 0, part.mesh.count)
  }

  // ---- Software path -----------------------------------------------------------
  function rasterize(context: CanvasRenderingContext2D, W: number, H: number, view: Mat4, width: number, height: number, eyePos: Vec3, pose: Pose) {
    const image = context.createImageData(W, H)
    const pixels = image.data
    const depth = new Float32Array(W * H).fill(-Infinity)
    const sx = (x: number, y: number, z: number) => W / 2 + (view[0] * x + view[4] * y + view[8] * z + view[12]) * (W / width)
    const sy = (x: number, y: number, z: number) => H / 2 - (view[1] * x + view[5] * y + view[9] * z + view[13]) * (H / height)

    // Ground shadow as a soft ellipse.
    const gx = sx(0, 0, 0)
    const gy = sy(0, 0, 0)
    for (let y = Math.max(0, Math.floor(gy - H * 0.1)); y < Math.min(H, gy + H * 0.1); y++) {
      for (let x = Math.max(0, Math.floor(gx - W * 0.27)); x < Math.min(W, gx + W * 0.27); x++) {
        const rr = ((x - gx) / (W * 0.24)) ** 2 + ((y - gy) / (H * 0.083)) ** 2
        if (rr < 1) {
          const i = (y * W + x) * 4
          pixels[i] = 114
          pixels[i + 1] = 72
          pixels[i + 2] = 18
          pixels[i + 3] = Math.round(77 * (1 - rr) ** 2)
        }
      }
    }

    for (const part of parts) {
      if (part.group === "shadow") continue
      const m = worldMatrix(part, pose)
      const d = part.mesh.data
      const projected = new Float32Array(part.mesh.count * 6)
      let q = 0
      for (let k = 0; k < d.length; k += 6) {
        const [x, y, z, nx, ny, nz] = [d[k], d[k + 1], d[k + 2], d[k + 3], d[k + 4], d[k + 5]]
        const wx = m[0] * x + m[4] * y + m[8] * z + m[12]
        const wy = m[1] * x + m[5] * y + m[9] * z + m[13]
        const wz = m[2] * x + m[6] * y + m[10] * z + m[14]
        const n = normalize([m[0] * nx + m[4] * ny + m[8] * nz, m[1] * nx + m[5] * ny + m[9] * nz, m[2] * nx + m[6] * ny + m[10] * nz])
        const light = 0.48 + 0.59 * Math.max(0, dot(n, LIGHT)) + 0.19 * Math.max(0, dot(n, RIM))
        const toEye = normalize([eyePos[0] - wx, eyePos[1] - wy, eyePos[2] - wz])
        const half = normalize([LIGHT[0] + toEye[0], LIGHT[1] + toEye[1], LIGHT[2] + toEye[2]])
        const spec = Math.pow(Math.max(0, dot(n, half)), part.shine) * 0.27
        const [r, g, b] = part.color
        projected[q++] = sx(wx, wy, wz)
        projected[q++] = sy(wx, wy, wz)
        projected[q++] = view[2] * wx + view[6] * wy + view[10] * wz + view[14]
        projected[q++] = Math.min(255, (part.unlit ? r : r * light + spec) * 255)
        projected[q++] = Math.min(255, (part.unlit ? g : g * light + spec * 0.92) * 255)
        projected[q++] = Math.min(255, (part.unlit ? b : b * light + spec * 0.68) * 255)
      }
      for (let k = 0; k < projected.length; k += 18) {
        const ax = projected[k], ay = projected[k + 1]
        const bx = projected[k + 6], by = projected[k + 7]
        const cx = projected[k + 12], cy = projected[k + 13]
        const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if (Math.abs(den) < 0.00001) continue
        const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
        const maxX = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)))
        const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)))
        const maxY = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)))
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const u = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / den
            const v = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / den
            const w = 1 - u - v
            if (u < -0.0001 || v < -0.0001 || w < -0.0001) continue
            const z = u * projected[k + 2] + v * projected[k + 8] + w * projected[k + 14]
            let i = y * W + x
            if (z <= depth[i]) continue
            depth[i] = z
            i *= 4
            pixels[i] = u * projected[k + 3] + v * projected[k + 9] + w * projected[k + 15]
            pixels[i + 1] = u * projected[k + 4] + v * projected[k + 10] + w * projected[k + 16]
            pixels[i + 2] = u * projected[k + 5] + v * projected[k + 11] + w * projected[k + 17]
            pixels[i + 3] = 255
          }
        }
      }
    }
    context.putImageData(image, 0, 0)
  }

  // ---- Loop --------------------------------------------------------------------
  function render(time: number) {
    if (!alive) return
    frame = 0
    if (!visible) return
    const cssWidth = canvas.clientWidth
    const cssHeight = canvas.clientHeight
    if (cssWidth && cssHeight) {
      const dpr = gl ? Math.min(devicePixelRatio || 1, 1.75) : Math.min(1, 920 / cssWidth)
      const W = Math.round(cssWidth * dpr)
      const H = Math.round(cssHeight * dpr)
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
      }

      const animate = !!gl && !reduceMotion
      const previousAngle = angle
      angle = gl ? angle + (targetAngle - angle) * 0.12 : targetAngle
      elevation = gl ? elevation + (targetElevation - elevation) * 0.12 : targetElevation
      lookX += (targetLookX - lookX) * 0.1
      lookY += (targetLookY - lookY) * 0.1
      // The wheels roll as the camera orbits (and a little while idling).
      roll += (angle - previousAngle) * 2.4 + (animate ? 0.006 : 0)

      // Hop: a 900 ms parabola with a full turn.
      const hopT = (time - hopStart) / 900
      const hopping = hopT >= 0 && hopT < 1
      const hop = hopping ? Math.sin(hopT * Math.PI) * 0.9 : 0
      const spin = hopping ? (1 - Math.cos(hopT * Math.PI)) * Math.PI : 0
      if (hopping) roll += 0.25

      let blink = 1
      if (animate) {
        if (time > nextBlink + 140) nextBlink = time + 2200 + ((time * 7) % 2600)
        if (time > nextBlink) blink = 0.12
      }

      const pose: Pose = {
        bob: animate ? Math.sin(time / 520) * 0.035 : 0,
        hop,
        blink,
        lookX: animate ? lookX : 0,
        lookY: animate ? lookY : 0,
        roll: gl ? roll : 0,
        glow: animate ? 0.55 + 0.45 * Math.sin(time / 380) : 0.6,
      }
      const idle = animate ? Math.sin(time / 1600) * 0.035 : 0
      const { eye, view, width, height } = camera(idle + spin, scrollProgress(), W / H)

      if (gl) {
        gl.viewport(0, 0, W, H)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        gl.uniformMatrix4fv(uniforms.view, false, view)
        gl.uniformMatrix4fv(uniforms.projection, false, orthographic(width, height))
        gl.uniform3fv(uniforms.camera, eye)
        gl.depthMask(false)
        for (const part of parts) if (part.group === "shadow") drawPart(gl, part, worldMatrix(part, pose), part.unlit, part.opacity * (1 - Math.min(0.5, hop * 0.6)))
        gl.depthMask(true)
        for (const part of parts) {
          if (part.group === "shadow") continue
          drawPart(gl, part, worldMatrix(part, pose), part.group === "orb" ? pose.glow : part.unlit)
        }
      } else if (ctx) {
        // The CPU path draws only when the view changes.
        const stamp = [W, H, angle.toFixed(3), elevation.toFixed(3)].join("/")
        if (stamp !== lastStamp) {
          rasterize(ctx, W, H, view, width, height, eye, pose)
          lastStamp = stamp
        }
      }
    }
    frame = requestAnimationFrame(render)
  }

  const schedule = () => {
    if (alive && visible && !frame) frame = requestAnimationFrame(render)
  }

  // ---- Input -------------------------------------------------------------------
  function onPointerDown(event: PointerEvent) {
    dragging = true
    moved = 0
    lastX = event.clientX
    lastY = event.clientY
    canvas.setPointerCapture(event.pointerId)
  }
  function onPointerMove(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    targetLookX = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1))
    targetLookY = Math.max(-1, Math.min(1, -(((event.clientY - rect.top) / rect.height) * 2 - 1)))
    if (!dragging) return
    moved += Math.abs(event.clientX - lastX) + Math.abs(event.clientY - lastY)
    targetAngle += (event.clientX - lastX) * 0.009
    targetElevation = Math.max(0.05, Math.min(0.67, targetElevation + (event.clientY - lastY) * 0.004))
    lastX = event.clientX
    lastY = event.clientY
  }
  function onPointerUp() {
    // A click (not a drag) makes the rover hop.
    if (dragging && moved < 6 && gl && !reduceMotion) hopStart = performance.now()
    dragging = false
  }
  function onPointerLeave() {
    targetLookX = 0
    targetLookY = 0
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowLeft") targetAngle -= 0.18
    else if (event.key === "ArrowRight") targetAngle += 0.18
    else if (event.key === "ArrowUp") targetElevation = Math.min(0.67, targetElevation + 0.07)
    else if (event.key === "ArrowDown") targetElevation = Math.max(0.05, targetElevation - 0.07)
    else if ((event.key === " " || event.key === "Enter") && gl && !reduceMotion) hopStart = performance.now()
    else return
    event.preventDefault()
  }
  function onVisibility() {
    visible = !document.hidden && onScreen
    schedule()
  }

  let onScreen = true
  const observer = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting
    onVisibility()
  })
  observer.observe(canvas)

  canvas.addEventListener("pointerdown", onPointerDown)
  canvas.addEventListener("pointermove", onPointerMove)
  canvas.addEventListener("pointerup", onPointerUp)
  canvas.addEventListener("pointercancel", onPointerUp)
  canvas.addEventListener("pointerleave", onPointerLeave)
  canvas.addEventListener("keydown", onKeyDown)
  document.addEventListener("visibilitychange", onVisibility)
  schedule()

  return () => {
    alive = false
    cancelAnimationFrame(frame)
    observer.disconnect()
    canvas.removeEventListener("pointerdown", onPointerDown)
    canvas.removeEventListener("pointermove", onPointerMove)
    canvas.removeEventListener("pointerup", onPointerUp)
    canvas.removeEventListener("pointercancel", onPointerUp)
    canvas.removeEventListener("pointerleave", onPointerLeave)
    canvas.removeEventListener("keydown", onKeyDown)
    document.removeEventListener("visibilitychange", onVisibility)
    if (gl) {
      for (const mesh of meshes) gl.deleteBuffer(mesh.buffer)
      gl.deleteProgram(program)
    }
  }
}
