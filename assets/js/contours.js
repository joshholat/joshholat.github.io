(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.className = 'contours';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);

    const toggle = document.createElement('button');
    toggle.className = 'motion-toggle';
    toggle.type = 'button';
    const tools = document.createElement('div');
    tools.className = 'appearance';
    const theme = document.createElement('button');
    theme.className = 'theme-toggle';
    theme.type = 'button';
    tools.append(theme, toggle);
    canvas.after(tools);

    let neon = document.documentElement.dataset.theme === 'neon';
    function applyTheme() {
        document.documentElement.dataset.theme = neon ? 'neon' : 'terrain';
        const next = neon ? 'Terrain' : 'Neon';
        theme.textContent = next;
        theme.setAttribute('aria-label', 'Switch to ' + next + ' theme');
        theme.title = 'Switch to ' + next + ' theme';
    }
    applyTheme();
    theme.addEventListener('click', () => {
        neon = !neon;
        applyTheme();
        try { localStorage.setItem('siteTheme', neon ? 'neon' : 'terrain'); } catch {}
        draw();
    });
    window.addEventListener('storage', event => {
        if (event.key !== 'siteTheme') return;
        neon = event.newValue === 'neon';
        applyTheme();
        draw();
    });

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const compact = matchMedia('(max-width: 760px)');
    const pointer = { x: 0, y: 0, strength: 0 };
    const target = { ...pointer };
    let width, height, grid, terrain, columnWave, cols, rows, spacing;
    let time = 0, last = 0, frame = 0;
    let paused = false;
    try { paused = localStorage.getItem('pauseContours') === 'yes'; } catch {}

    // Cache the terrain at resize time. Two slow waves and the pointer
    // deform the elevation field without adding noise from frame to frame.
    function resize() {
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        const scale = Math.min(devicePixelRatio, 2, Math.sqrt(4200000 / (width * height)));
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        ctx.scale(scale, scale);
        spacing = Math.max(6, Math.ceil(Math.sqrt(width * height / 36000)));
        cols = Math.ceil(width / spacing) + 1;
        rows = Math.ceil(height / spacing) + 1;
        grid = new Float32Array(cols * rows);
        terrain = new Float32Array(grid.length);
        columnWave = new Float32Array(cols);
        const { sin, cos } = Math;
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const x = col * spacing / 121;
                const y = row * spacing / 121;
                const u = x + 0.37 * sin(y * 1.7 + x * 0.6);
                const v = y + 0.29 * cos(x * 1.5 - y * 0.7);
                terrain[row * cols + col] = 5.1 * cos(u * 0.92 + v * 0.65)
                    + 4.3 * sin(v * 1.1 - u * 0.6) + 2.7 * cos(v * 1.53 + u * 1.2)
                    + 0.75 * sin(2.5 * x + 2.3 * y) + 0.42 * cos(3.8 * y - 1.2 * x);
            }
        }
        pointer.x = target.x = width / 2;
        pointer.y = target.y = height / 2;
        pointer.strength = target.strength = 0;
        draw();
    }

    function elevations() {
        // Tilt the field slightly even when the pointer is over the text panel.
        const tiltX = (pointer.x / width - 0.5) * pointer.strength;
        const tiltY = (pointer.y / height - 0.5) * pointer.strength;
        const radius = Math.min(width, height, 880) * 0.31;
        for (let col = 0; col < cols; col++) {
            columnWave[col] = 1.35 * Math.sin(col * spacing / 130 + time * 0.28 - tiltX);
        }
        for (let row = 0; row < rows; row++) {
            const y = row * spacing;
            const wave = 1.65 * Math.cos(y / 143 - time * 0.22 - tiltY);
            const dy = (y - pointer.y) / radius;
            for (let col = 0; col < cols; col++) {
                const i = row * cols + col;
                const dx = (col * spacing - pointer.x) / radius;
                const falloff = Math.max(0, 1 - dx * dx - dy * dy);
                grid[i] = terrain[i] + columnWave[col] + wave
                    + 5.8 * pointer.strength * falloff * falloff;
            }
        }
    }

    // A receding wireframe surface. Sample each row at a fixed world depth
    // so the hills stay connected as they move toward the viewer.
    function drawNeon() {
        const lookX = (pointer.x / width - 0.5) * pointer.strength;
        const lookY = (pointer.y / height - 0.5) * pointer.strength;
        const center = width * (0.5 + lookX * 0.14);
        const horizon = height * (0.14 + lookY * 0.08);
        const unit = Math.min(height, 900);
        const pitch = Math.max(46, width / 30);
        const side = Math.ceil(width * 0.64 / (pitch * 0.27)) + 2;
        const travel = time * 0.74;
        const first = Math.floor(travel);
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.lineJoin = 'round';

        // The camera moves a little with the pointer. The horizon stays quiet.
        const sky = ctx.createRadialGradient(center, horizon, 0, center, horizon, width * 0.68);
        sky.addColorStop(0, 'rgba(14, 99, 236, 0.32)');
        sky.addColorStop(1, 'rgba(5, 22, 65, 0)');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, width, height);
        for (let i = 1; i <= 85; i++) {
            const x = ((i * 0.618034) % 1) * width + lookX * (i % 13);
            const y = ((i * 0.754878) % 1) * height * 0.24;
            ctx.fillStyle = i % 4 === 0 ? '#9ef5ff' : '#4777ae';
            ctx.fillRect(x, y, 1.4, 1.4);
        }

        // Reuse the previous row's coordinates as each new rib is drawn.
        const previous = new Float32Array((2 * side + 1) * 2);
        for (let row = 0; row <= 42; row++) {
            const z = first - row;
            const depth = (travel - z) / 36;
            const scale = 0.27 + depth * 0.85;
            const y = horizon + height * (0.32 * depth + 0.55 * depth * depth);
            const band = new Path2D();
            const ribs = new Path2D();
            for (let col = -side; col <= side; col++) {
                const x = center + (col * pitch - lookX * 190) * scale;
                const u = col * 0.29;
                const v = z * 0.29;
                const ridge = Math.sin(u + v * 0.53) * 0.53 + Math.cos(v - u * 0.44) * 0.44
                    + Math.sin(u * 1.64 - v * 1.21) * 0.22;
                const dx = (x - pointer.x) / 250;
                const dy = (y - pointer.y) / 250;
                const lift = Math.max(0, 1 - dx * dx - dy * dy) * pointer.strength;
                const py = y - unit * (ridge * (0.13 - 0.054 * depth) + lift * lift * 0.09);
                const i = (col + side) * 2;
                if (i === 0) band.moveTo(x, py);
                else band.lineTo(x, py);
                if (row > 0) {
                    ribs.moveTo(previous[i], previous[i + 1]);
                    ribs.lineTo(x, py);
                }
                previous[i] = x;
                previous[i + 1] = py;
            }
            // Occlude lines behind the crest before drawing the near face.
            const fill = new Path2D(band);
            fill.lineTo(width, height);
            fill.lineTo(0, height);
            fill.closePath();
            ctx.globalAlpha = Math.min(1, depth * 5);
            ctx.fillStyle = '#030c1d';
            ctx.fill(fill);
            ctx.strokeStyle = '#1263c8';
            ctx.lineWidth = 0.85;
            ctx.stroke(ribs);
            const highlight = z % 7 === 0;
            ctx.strokeStyle = highlight ? '#41efff' : '#068bd3';
            if (highlight) {
                ctx.lineWidth = 6;
                ctx.globalAlpha *= 0.13;
                ctx.stroke(band);
                ctx.globalAlpha = Math.min(1, depth * 5);
            }
            ctx.lineWidth = highlight ? 1.6 : 0.85;
            ctx.stroke(band);
            // Bright segments travel along alternate ridges.
            if (highlight) {
                const phase = time * 0.10 + z * 0.071;
                const x = width * (0.5 + 0.63 * Math.sin(phase));
                const streak = ctx.createLinearGradient(x - 170, 0, x + 170, 0);
                streak.addColorStop(0, 'rgba(255, 120, 24, 0)');
                streak.addColorStop(0.45, '#ff7818');
                streak.addColorStop(0.54, '#ffefbc');
                streak.addColorStop(1, 'rgba(255, 120, 24, 0)');
                ctx.strokeStyle = streak;
                ctx.lineWidth = 3;
                ctx.stroke(band);
            }
            ctx.globalAlpha = 1;
        }
        ctx.restore();
    }

    // Interpolate the crossings of each elevation with a grid cell's edges.
    // Batch the segments into just two strokes, with every fifth line in gold.
    function draw() {
        if (neon) return drawNeon();
        elevations();
        const fine = new Path2D();
        const major = new Path2D();
        const s = spacing;
        for (let row = 0; row < rows - 1; row++) {
            const y = row * s;
            for (let col = 0; col < cols - 1; col++) {
                const x = col * s, i = row * cols + col;
                const a = grid[i], b = grid[i + 1], c = grid[i + cols + 1], d = grid[i + cols];
                const low = Math.min(a, b, c, d), high = Math.max(a, b, c, d);
                for (let h = Math.floor(low) + 1; h <= high; h++) {
                    const path = h % 5 === 0 ? major : fine;
                    const top = (a < h) !== (b < h);
                    const right = (b < h) !== (c < h);
                    const bottom = (c < h) !== (d < h);
                    const left = (a < h) !== (d < h);
                    if (top) path.moveTo(x + s * (h - a) / (b - a), y);
                    if (right) {
                        const ry = y + s * (h - b) / (c - b);
                        if (top) path.lineTo(x + s, ry);
                        else path.moveTo(x + s, ry);
                    }
                    if (bottom) {
                        const bx = x + s * (h - d) / (c - d);
                        if (top === right) path.moveTo(bx, y + s);
                        else path.lineTo(bx, y + s);
                    }
                    if (left) path.lineTo(x, y + s * (h - a) / (d - a));
                }
            }
        }
        ctx.clearRect(0, 0, width, height);
        const light = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 265);
        light.addColorStop(0, 'rgba(193, 244, 176, ' + (0.38 + 0.5 * pointer.strength) + ')');
        light.addColorStop(1, 'rgba(135, 197, 164, 0.34)');
        ctx.strokeStyle = light;
        ctx.lineWidth = 0.95;
        ctx.stroke(fine);
        ctx.strokeStyle = 'rgba(235, 184, 93, 0.56)';
        ctx.lineWidth = 1.25;
        ctx.stroke(major);
    }

    function animate(now) {
        frame = requestAnimationFrame(animate);
        if (now - last < 1000 / 30 - 1) return;
        const elapsed = Math.min(0.08, (now - last) / 1000);
        last = now;
        time += elapsed;
        const follow = 1 - Math.exp(-elapsed * 7);
        for (const key of ['x', 'y', 'strength']) {
            pointer[key] += (target[key] - pointer[key]) * follow;
        }
        draw();
    }

    function updateMotion() {
        cancelAnimationFrame(frame);
        const still = reduced.matches || compact.matches;
        toggle.hidden = still;
        toggle.classList.toggle('paused', paused);
        toggle.title = paused ? 'Play background motion' : 'Pause background motion';
        toggle.setAttribute('aria-label', toggle.title);
        if (document.hidden) return;
        if (still) {
            pointer.strength = target.strength = 0;
            draw();
            return;
        }
        if (paused) return;
        last = performance.now();
        frame = requestAnimationFrame(animate);
    }

    toggle.addEventListener('click', () => {
        paused = !paused;
        try { localStorage.setItem('pauseContours', paused ? 'yes' : 'no'); } catch {}
        updateMotion();
    });
    window.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch' || paused || reduced.matches || compact.matches) return;
        target.x = event.clientX;
        target.y = event.clientY;
        target.strength = 1;
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { target.strength = 0; });
    window.addEventListener('resize', resize);
    window.addEventListener('blur', () => { target.strength = 0; });
    document.addEventListener('visibilitychange', updateMotion);
    reduced.addEventListener('change', updateMotion);
    compact.addEventListener('change', updateMotion);
    resize();
    updateMotion();
})();
