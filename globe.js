const radians = degrees => degrees * Math.PI / 180;
const fullTurn = 2 * Math.PI;

function cameraAxes(yaw, pitch) {
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  return {
    right: [cosYaw, 0, -sinYaw],
    up: [-sinYaw * sinPitch, cosPitch, -cosYaw * sinPitch],
    forward: [sinYaw * cosPitch, sinPitch, cosYaw * cosPitch],
  };
}

function createGlobe(canvas, reportError) {
  const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false });
  if (!gl) {
    reportError("This browser could not start the 3D Earth renderer.");
    return () => {};
  }

  const vertexSource = `
    attribute vec2 a_position;
    void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
  `;
  const fragmentSource = `
    precision highp float;
    uniform sampler2D u_earth;
    uniform vec2 u_center;
    uniform float u_radius;
    uniform float u_spin;
    uniform float u_opacity;
    uniform vec3 u_right;
    uniform vec3 u_up;
    uniform vec3 u_forward;

    void main() {
      vec2 point = (gl_FragCoord.xy - u_center) / u_radius;
      float distance = length(point);
      if (distance > 1.065) discard;

      vec3 sun = normalize(vec3(0.67, 0.38, 0.45));
      float haloLight = 0.25 + 0.75 * max(0.0, dot(normalize(vec3(point, 0.12)), sun));
      float halo = exp(-max(0.0, distance - 1.0) * 105.0) * haloLight;
      if (distance > 1.0) {
        gl_FragColor = vec4(0.17, 0.55, 1.0, halo * 0.62 * u_opacity);
        return;
      }

      vec3 normal = vec3(point, sqrt(max(0.0, 1.0 - dot(point, point))));
      vec3 world = normal.x * u_right + normal.y * u_up + normal.z * u_forward;
      float longitude = atan(world.x, world.z) - u_spin;
      float latitude = asin(clamp(world.y, -1.0, 1.0));
      vec2 uv = vec2(fract(longitude / 6.2831853 + 0.5), 0.5 - latitude / 3.14159265);
      vec3 surface = texture2D(u_earth, uv).rgb;
      float sunlight = smoothstep(-0.18, 0.58, dot(normal, sun));
      vec3 shaded = surface * (0.15 + 0.93 * sunlight) + vec3(0.015, 0.032, 0.07);
      float rim = pow(1.0 - normal.z, 5.0) * (0.24 + 0.76 * sunlight);
      shaded = mix(shaded, vec3(0.18, 0.54, 0.98), rim * 0.82);
      gl_FragColor = vec4(shaded, u_opacity);
    }
  `;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (error) {
    console.error(error);
    reportError("The 3D Earth renderer could not load.");
    return () => {};
  }
  gl.useProgram(program);

  const vertices = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uniforms = {};
  for (const key of ["earth", "center", "radius", "spin", "opacity", "right", "up", "forward"]) {
    uniforms[key] = gl.getUniformLocation(program, "u_" + key);
  }
  gl.uniform1i(uniforms.earth, 0);

  let ready = false;
  const image = new Image();
  image.onload = () => {
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      ready = true;
      canvas.dispatchEvent(new Event("texture-ready"));
    } catch (error) {
      console.error(error);
      reportError("The Earth texture could not be loaded. Open the app through its local server.");
    }
  };
  image.onerror = () => reportError("The Earth texture could not be loaded.");
  image.src = "assets/earth.jpg";

  return ({ centerX, centerY, radius, axes, spin, opacity, pixelRatio }) => {
    if (!ready) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uniforms.center, centerX * pixelRatio, canvas.height - centerY * pixelRatio);
    gl.uniform1f(uniforms.radius, radius * pixelRatio);
    gl.uniform1f(uniforms.spin, spin);
    gl.uniform1f(uniforms.opacity, opacity);
    gl.uniform3fv(uniforms.right, axes.right);
    gl.uniform3fv(uniforms.up, axes.up);
    gl.uniform3fv(uniforms.forward, axes.forward);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
