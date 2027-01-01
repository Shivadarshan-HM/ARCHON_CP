// Orthographic instancing in screen-space lanes keeps text independent of camera tilt.
export type Solid = { x: number; y: number; radius: number; color: string; stack: boolean }
const vertex = `
attribute vec3 position;
attribute vec3 color;
attribute vec3 anchor;
uniform vec2 viewport;
uniform vec2 angle;
varying vec3 tint;
void main(){
 float s=sin(angle.x),c=cos(angle.x),t=sin(angle.y),u=cos(angle.y);
 float x=c*position.x-s*position.z;
 float z=s*position.x+c*position.z;
 vec2 pixel=anchor.xy+anchor.z*vec2(x,t*z-u*position.y);
 gl_Position=vec4(pixel/viewport*vec2(2.,-2.)+vec2(-1.,1.),-(u*z+t*position.y)*.4,1.);
 tint=color;
}`
const fragment = `precision mediump float;
varying vec3 tint;
void main(){gl_FragColor=vec4(tint,1.);}`
export function renderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, depth: true })
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  function compile(type: number, source: string) {
    const shader = gl!.createShader(type)
    if (!shader) return false
    gl!.shaderSource(shader, source)
    gl!.compileShader(shader)
    gl!.attachShader(program!, shader)
    gl!.deleteShader(shader)
    return gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)
  }
  if (compile(gl.VERTEX_SHADER, vertex) && compile(gl.FRAGMENT_SHADER, fragment))
    gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return
  }
  const buffer = gl.createBuffer()
  if (!buffer) {
    gl.deleteProgram(program)
    return
  }
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  ;['position', 'color', 'anchor'].forEach((name, i) => {
    const a = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 36, i * 12)
  })
  const viewport = gl.getUniformLocation(program, 'viewport'),
    angle = gl.getUniformLocation(program, 'angle')
  return {
    close() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
    draw(items: Solid[], width: number, height: number, yaw: number, pitch: number) {
      const scale = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.round(width * scale),
        h = Math.round(height * scale)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      gl.viewport(0, 0, w, h)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform2f(viewport, width, height)
      gl.uniform2f(angle, yaw, pitch)
      const data: number[] = []
      const rim = [
        [-0.62, -0.78],
        [0.62, -0.78],
        [0.78, -0.62],
        [0.78, 0.62],
        [0.62, 0.78],
        [-0.62, 0.78],
        [-0.78, 0.62],
        [-0.78, -0.62],
      ]
      for (const item of items) {
        const rgb = [1, 3, 5].map((i) => parseInt(item.color.slice(i, i + 2), 16) / 255)
        function point([x, z]: number[], y: number, k: number, r = 1) {
          data.push(
            x * r,
            y,
            z * r,
            rgb[0] * k,
            rgb[1] * k,
            rgb[2] * k,
            item.x,
            item.y,
            item.radius,
          )
        }
        for (const base of item.stack ? [-0.64, -0.27, 0.1] : [-0.28]) {
          const top = base + (item.stack ? 0.24 : 0.54)
          rim.forEach((a, i) => {
            const b = rim[(i + 1) % 8],
              shade = 0.68 + 0.16 * Math.sin((i * Math.PI) / 4 + yaw)
            point(a, base, shade)
            point(b, base, shade)
            point(b, top, shade + 0.14)
            point(a, base, shade)
            point(b, top, shade + 0.14)
            point(a, top, shade + 0.14)
            point([0, 0], top, 1.25)
            point(a, top, 1 - a[1] * 0.18)
            point(b, top, 1 - b[1] * 0.18)
          })
        }
      }
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW)
      gl.drawArrays(gl.TRIANGLES, 0, data.length / 9)
    },
  }
}
