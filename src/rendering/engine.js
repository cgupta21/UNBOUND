const PCRenderEngine = (() => {
  // --- WebGL Context, Shaders, Buffers & Geometry Builder ---

  function createEngine(canvas) {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw Error(
        'WebGL is unavailable. Enable hardware acceleration in your browser and reopen the game.'
      );
    }

    const pi = Math.PI,
      ta = pi * 2;

    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      return s;
    };

    function program(v, f) {
      const p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, v));
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, f));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
      return p;
    }

    const sky = program(
      'attribute vec2 a;varying vec2 uv;void main(){uv=a;gl_Position=vec4(a,.99999,1.);}',
      `
      precision mediump float;varying vec2 uv;uniform vec3 rightV,upV,forwardV;uniform vec2 lens;uniform float light,tm;
      float hash(vec2 p){return fract(sin(dot(p,vec2(12.989,78.233)))*4375.54);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
      void main(){vec3 d=normalize(forwardV+rightV*uv.x*lens.x+upV*uv.y*lens.y);float h=max(0.,d.y);
        vec3 dusk=mix(vec3(.99,.70,.51),vec3(.94,.55,.62),smoothstep(.0,.17,h));dusk=mix(dusk,vec3(.44,.46,.70),smoothstep(.12,.55,h));dusk=mix(dusk,vec3(.17,.27,.48),smoothstep(.48,1.,h));
        vec3 night=mix(vec3(.25,.24,.37),vec3(.035,.075,.17),smoothstep(0.,.48,h));vec3 col=mix(night,dusk,light);
        vec3 sun=normalize(vec3(-.37,.155,-.94));float sd=length(d-sun);col+=vec3(.32,.13,.02)*exp(-sd*6.)*light;
        col=mix(col,mix(vec3(.91,.89,.79),vec3(1.,.91,.61),light),1.-smoothstep(.052,.056,sd));
        col+=vec3(.22,.09,.035)*exp(-sd*sd*105.)*light;vec2 cp=d.xz/max(.055,d.y+.045)*vec2(2.,7.)+tm*.0004;float cloud=noise(cp)*.6+noise(cp*2.1)*.3+noise(cp*4.2)*.1;
        col=mix(col,mix(vec3(.25,.25,.40),vec3(.99,.75,.72),light),smoothstep(.58,.80,cloud)*smoothstep(.035,.14,h)*.48);gl_FragColor=vec4(col,1.);}`
    );

    const mesh = program(
      `attribute vec3 pos,col;attribute vec2 uv;attribute float mat;uniform vec3 eye,rightV,upV,forwardV,offset;uniform vec2 lens,rot;uniform float walk;
      varying vec3 color,world,viewRay;varying vec2 tex;varying float material,depth;
      void main(){vec3 p=pos;if(walk!=0.&&p.y<.83)p.z+=sin(walk)*sign(p.x)*(.83-p.y)*.48;
      world=vec3(p.x*rot.x-p.z*rot.y,p.y,p.x*rot.y+p.z*rot.x)+offset;vec3 d=world-eye;viewRay=-d;depth=dot(d,forwardV);
      gl_Position=vec4(dot(d,rightV)/lens.x,dot(d,upV)/lens.y,depth*1.0006-.2801,depth);color=col;tex=uv;material=mat;}`,
      `
      precision mediump float;varying vec3 color,world,viewRay;varying vec2 tex;varying float material,depth;uniform float light,tm;uniform sampler2D atlas;uniform vec4 roadCars[4];uniform vec4 lamps;uniform float lensPower;
      void main(){vec3 c=color;if(material>.5&&material<1.5)c*=texture2D(atlas,tex).rgb;
        if(material>2.5&&material<3.5){
          vec3 view=normalize(viewRay);
          float a=world.z*1.45+world.x*.42+tm*1.1,b=world.z*.63-world.x*1.21+tm*.85;
          vec3 n=normalize(vec3(.07*cos(a)-.09*cos(b),1.,.16*cos(a)+.06*cos(b)));
          float grazing=pow(1.-clamp(dot(n,view),0.,1.),3.);
          vec3 reflection=mix(vec3(.32,.41,.58),vec3(.93,.59,.52),light);
          c=mix(c,reflection,.12+.52*grazing);
          vec3 halfVector=normalize(view+normalize(vec3(-.37,.155,-.94)));
          c+=light*vec3(1.,.73,.43)*pow(max(dot(n,halfVector),0.),85.);
        }
        if(material>5.5&&material<6.5){
          vec3 view=normalize(viewRay);
          float skyline=smoothstep(-.15,.65,-view.y);
          c=mix(c,mix(vec3(.93,.60,.53),vec3(.29,.52,.66),skyline),.28+.16*sin(world.y*.24));
        }
        if(material>3.5&&material<4.5){float grit=fract(sin(dot(floor(world.xz*7.),vec2(12.989,7.233)))*127.41);c+=vec3(.018)*(grit-.5);}
        c*=mix(vec3(.27,.32,.51),vec3(1.),light);
        if(material>4.5&&material<5.5)c=mix(c,vec3(.99,.72,.40),.79*(1.-light));
        if(material>1.5&&material<2.5)c=mix(c,color*1.2,.80);
        if((material>6.5&&material<7.5)||material>9.5){
          vec2 pane=fract(tex),cell=floor(tex);
          float edge=min(min(pane.x-.12,.88-pane.x),min(pane.y-.15,.82-pane.y));
          if(material>9.5&&material<10.5)edge=min(min(pane.x-.08,.92-pane.x),min(pane.y-.07,.96-pane.y));
          if(material>10.5&&material<11.5)edge=min(min(pane.x-.025,.975-pane.x),min(pane.y-.18,.72-pane.y));
          if(material>11.5)edge=min(edge,.40-abs(pane.x-.5)-.30*max(0.,pane.y-.57));
          float interior=smoothstep(-.016,.016,edge);
          float room=fract(sin(mod(dot(cell,vec2(3.17,7.31)),6.283))*459.31);
          vec3 glass=mix(vec3(.07,.13,.18),vec3(.31,.43,.49),pane.y*.65+room*.35);
          vec3 lamp=mix(vec3(.64,.93,.97),vec3(1.,.79,.53),step(.77,room));
          float lit=smoothstep(.56,.62,room);
          glass=mix(glass,lamp*(.8+.2*pane.y),lit);
          c=mix(c,glass,interior);
          c+=lamp*lit*.12*exp(-abs(edge)*13.);
        }
        if(material>7.5&&material<8.5)c=mix(vec3(.30,.32,.34),vec3(1.,.94,.76),lensPower);
        if(material>8.5&&material<9.5){
          float rim=pow(1.-abs(normalize(viewRay).y),4.);
          c+=vec3(.21,.14,.20)*rim*(.4+.6*light);
        }
        if(material>3.5&&material<4.5){
          float sheen=pow(1.-abs(normalize(viewRay).y),6.);
          float streak=.65+.35*sin(world.x*8.+sin(world.z*.7));
          c+=sheen*streak*mix(vec3(.08,.08,.15),vec3(.17,.095,.11),light);
          for(int i=0;i<4;i++){
            vec2 front=roadCars[i].zw,delta=world.xz-roadCars[i].xy;
            float along=dot(delta,front),across=dot(delta,vec2(-front.y,front.x));
            float shadow=1.-smoothstep(.55,1.55,length(vec2((across-.52)/1.35,(along+.4)/2.65)));
            c*=1.-shadow*.62;
            float reach=max(0.,along-1.9),width=.34+reach*.14;
            float cone=exp(-pow(abs(abs(across)-.74)/width,2.))*smoothstep(1.8,2.8,along)*(1.-smoothstep(5.,27.,along));
            c+=lamps[i]*cone*vec3(.57,.48,.32)*(.8-.28*light);
            float tail=exp(-abs(abs(across)-.72)*3.)*smoothstep(2.,2.6,-along)*(1.-smoothstep(2.6,7.,-along));
            c+=vec3(.22,.018,.01)*tail*streak;
          }
        }
        vec3 haze=mix(vec3(.22,.23,.34),vec3(.94,.68,.61),light);c=mix(c,haze,(1.-exp(-max(depth-12.,0.)*.0033))*.92);gl_FragColor=vec4(c,1.);}`
    );

    const uniforms = (p, attrs, unifs) =>
      Object.fromEntries([
        ...attrs.map(k => [k, gl.getAttribLocation(p, k)]),
        ...unifs.map(k => [k, gl.getUniformLocation(p, k)]),
      ]);
    const su = uniforms(sky, ['a'], ['rightV', 'upV', 'forwardV', 'lens', 'light', 'tm']),
      mu = uniforms(
        mesh,
        ['pos', 'col', 'uv', 'mat'],
        [
          'eye',
          'rightV',
          'upV',
          'forwardV',
          'lens',
          'offset',
          'rot',
          'light',
          'walk',
          'tm',
          'atlas',
          'roadCars[0]',
          'lamps',
          'lensPower',
        ]
      );

    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    const colors = new Map();
    function rgb(s) {
      if (Array.isArray(s)) return s;
      if (!colors.has(s)) {
        const n = parseInt(s.slice(1), 16);
        colors.set(
          s,
          [n >> 16, (n >> 8) & 255, n & 255].map(x => x / 255)
        );
      }
      return colors.get(s);
    }
    const tint = (s, k) => rgb(s).map(x => x * k);

    let signLabels = [];
    class Geo {
      constructor() {
        this.data = [];
      }
      tri(a, b, c, col, mat = 0, uv) {
        const r = rgb(col);
        for (const [i, p] of [a, b, c].entries())
          this.data.push(...p, ...r, ...(uv?.[i] || [0, 0]), mat);
      }
      quad(a, b, c, d, col, mat = 0) {
        this.tri(a, b, c, col, mat);
        this.tri(a, c, d, col, mat);
      }
      box(x, y, z, w, h, d, col, mat = 0) {
        const l = x - w / 2,
          r = x + w / 2,
          b = z - d / 2,
          f = z + d / 2,
          t = y + h;
        this.quad([l, y, f], [r, y, f], [r, t, f], [l, t, f], tint(col, 0.84), mat);
        this.quad([r, y, b], [l, y, b], [l, t, b], [r, t, b], tint(col, 0.96), mat);
        this.quad([l, y, b], [l, y, f], [l, t, f], [l, t, b], tint(col, 1.02), mat);
        this.quad([r, y, f], [r, y, b], [r, t, b], [r, t, f], tint(col, 0.69), mat);
        this.quad([l, t, b], [r, t, b], [r, t, f], [l, t, f], tint(col, 1.12), mat);
      }
      ground(x, z, w, d, col, y = 0, mat = 0) {
        this.quad(
          [x - w / 2, y, z - d / 2],
          [x + w / 2, y, z - d / 2],
          [x + w / 2, y, z + d / 2],
          [x - w / 2, y, z + d / 2],
          col,
          mat
        );
      }
      disc(x, y, z, w, d, col, n = 12) {
        for (let i = 0; i < n; i++) {
          const a = (i * ta) / n,
            b = ((i + 1) * ta) / n;
          this.tri(
            [x, y, z],
            [x + Math.cos(a) * w, y, z + Math.sin(a) * d],
            [x + Math.cos(b) * w, y, z + Math.sin(b) * d],
            col
          );
        }
      }
      beam(a, b, r1, r2, col, n = 6) {
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          dz = b[2] - a[2],
          len = Math.hypot(dx, dy, dz) || 1,
          flat = Math.hypot(dx, dz),
          u = flat > 0.001 ? [dz / flat, 0, -dx / flat] : [1, 0, 0],
          v = [(dy * u[2]) / len, (dz * u[0] - dx * u[2]) / len, (-dy * u[0]) / len];
        const ring = (p, r, k) =>
          p.map((c, i) => c + r * (u[i] * Math.cos((k * ta) / n) + v[i] * Math.sin((k * ta) / n)));
        for (let i = 0; i < n; i++) {
          this.quad(
            ring(a, r1, i),
            ring(a, r1, i + 1),
            ring(b, r2, i + 1),
            ring(b, r2, i),
            tint(col, 0.79 + 0.2 * Math.cos((i * ta) / n))
          );
          this.tri(b, ring(b, r2, i), ring(b, r2, i + 1), col);
        }
      }
      sign(a, b, c, d, label) {
        const i = signLabels.indexOf(label),
          x = (i % 2) * 0.5,
          y = (Math.floor(i / 2) * 96) / 1024,
          uv = [
            [x + 0.002, y + 94 / 1024],
            [x + 0.498, y + 94 / 1024],
            [x + 0.498, y + 0.002],
            [x + 0.002, y + 0.002],
          ];
        this.tri(a, b, c, '#ffffff', 1, uv.slice(0, 3));
        this.tri(a, c, d, '#ffffff', 1, [uv[0], uv[2], uv[3]]);
      }
      upload() {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
        const n = this.data.length / 9;
        this.data = [];
        return { buf, n };
      }
    }

    const models = new Map();
    function cached(key, fn) {
      if (!models.has(key)) models.set(key, fn());
      return models.get(key);
    }

    let lastBuf = null;
    function draw(m, x = 0, y = 0, z = 0, h = 0, walk = 0) {
      if (m.buf !== lastBuf) {
        lastBuf = m.buf;
        gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
        gl.vertexAttribPointer(mu.pos, 3, gl.FLOAT, false, 36, 0);
        gl.vertexAttribPointer(mu.col, 3, gl.FLOAT, false, 36, 12);
        gl.vertexAttribPointer(mu.uv, 2, gl.FLOAT, false, 36, 24);
        gl.vertexAttribPointer(mu.mat, 1, gl.FLOAT, false, 36, 32);
      }
      gl.uniform3f(mu.offset, x, y, z);
      gl.uniform2f(mu.rot, Math.cos(h), Math.sin(h));
      gl.uniform1f(mu.walk, walk);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }

    function applyScene(u, right, up, forward, lens, aspect, light, time) {
      if (u === su) lastBuf = null;
      gl.uniform3fv(u.rightV, right);
      gl.uniform3fv(u.upV, up);
      gl.uniform3fv(u.forwardV, forward);
      gl.uniform2f(u.lens, lens * aspect, lens);
      gl.uniform1f(u.light, light);
      gl.uniform1f(u.tm, time % 1000);
    }

    return {
      gl,
      sky,
      mesh,
      su,
      mu,
      quadBuf,
      tint,
      Geo,
      cached,
      draw,
      applyScene,
      setLabels(labels) {
        signLabels = labels;
      },
    };
  }

  return { createEngine };
})();
