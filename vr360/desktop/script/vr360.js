/* Trang Khám phá Thái Nguyên 360°: ảnh toàn cảnh ở banner + trong card đang trỏ.
   Không có WebGL2 hoặc ảnh pano lỗi thì trang vẫn chạy với ảnh thường. */
(function () {
    'use strict';
    var root = document.querySelector('[data-vr]');
    if (!root) return;

    var goc = root.dataset.asset;
    var tinh = matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cards = Array.prototype.slice.call(root.querySelectorAll('[data-vr-card]'));
    var NGHIENG = -7;                    // độ cúi mặc định khi địa điểm không ghi riêng
    var diem = cards.map(function (c) {
        return { ten: c.dataset.ten, url: c.href, anh: c.dataset.anh, pano: c.dataset.pano, huong: +c.dataset.huong || 0, nghieng: +c.dataset.nghieng || NGHIENG };
    });
    var $ = function (s) { return root.querySelector(s); };
    var DO = Math.PI / 180;
    var kep = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
    var emRa = function (t) { return 1 - Math.pow(1 - t, 4); };
    var emHai = function (t) { return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2; };

    /* ---------- Ống kính 360: chiếu lập thể (stereographic), mở rộng góc nhìn thì thành "hành tinh nhỏ" ---------- */
    var VS = '#version 300 es\nin vec2 p;out vec2 q;uniform float tl;void main(){q=vec2(p.x*tl,p.y);gl_Position=vec4(p,0.,1.);}';
    var FS = '#version 300 es\nprecision highp float;in vec2 q;out vec4 c;uniform sampler2D A,B;uniform float t;uniform vec3 a,b;' +
        'vec4 nhin(sampler2D s,vec3 v){float r=length(q)*v.z,g=2.*atan(r);vec2 d=q/max(length(q),1e-5);' +
        'vec3 w=vec3(sin(g)*d,cos(g));float C=cos(v.y),S=sin(v.y);w=vec3(w.x,w.y*C+w.z*S,w.z*C-w.y*S);' +
        'C=cos(v.x);S=sin(v.x);w=vec3(w.x*C+w.z*S,w.y,w.z*C-w.x*S);' +
        'vec2 u=vec2(atan(w.x,w.z)/6.2831853+.5,.5-asin(clamp(w.y,-1.,1.))/3.14159265);' +
        'vec2 x=dFdx(u),y=dFdy(u);x.x-=round(x.x);y.x-=round(y.x);return textureGrad(s,u,x,y);}' +
        'void main(){c=nhin(A,a);if(t<1.)c=mix(nhin(B,b),c,t);c.a=1.;}';

    function OngKinh(canvas) {
        var gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
        if (!gl) return null;
        var pr = gl.createProgram();
        [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(function (s) {
            var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); gl.attachShader(pr, o);
        });
        gl.linkProgram(pr);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
        gl.useProgram(pr);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        var lp = gl.getAttribLocation(pr, 'p');
        gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
        var U = {}; ['A', 'B', 't', 'a', 'b', 'tl'].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
        gl.uniform1i(U.A, 0); gl.uniform1i(U.B, 1);
        var mat = false;
        canvas.addEventListener('webglcontextlost', function () { mat = true; canvas.classList.remove('is-on'); });
        return {
            max: gl.getParameter(gl.MAX_TEXTURE_SIZE),
            nap: function (anh) {
                var x = gl.createTexture();
                gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, x);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, anh);
                gl.generateMipmap(gl.TEXTURE_2D);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                return x;
            },
            bo: function (x) { if (x) gl.deleteTexture(x); },
            /* a, b = {yaw, pitch, fov} tính bằng độ; tron = tỉ lệ cảnh a đè lên cảnh b */
            ve: function (texA, a, texB, b, tron, dpr) {
                if (mat) return;
                var w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
                if (!w || !h) return;
                if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
                gl.viewport(0, 0, w, h);
                gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texA);
                gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texB || texA);
                gl.uniform1f(U.tl, w / h); gl.uniform1f(U.t, texB ? tron : 1);
                gl.uniform3f(U.a, a.yaw * DO, a.pitch * DO, Math.tan(a.fov * DO / 4));
                b = b || a;
                gl.uniform3f(U.b, b.yaw * DO, b.pitch * DO, Math.tan(b.fov * DO / 4));
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            }
        };
    }

    var khoAnh = {};
    function taiPano(ten, duoi) {
        return khoAnh[ten] || (khoAnh[ten] = fetch(goc + '/images/pano/' + ten + (duoi || '.webp'), { mode: 'cors' }).then(function (r) {
            if (!r.ok) throw new Error('pano ' + r.status);
            return r.blob();
        }).then(createImageBitmap).catch(function (e) { delete khoAnh[ten]; throw e; }));
    }

    /* ---------- Banner ---------- */
    var hero = $('[data-vr-hero]'), cv = $('[data-vr-hero-canvas]'), anhNen = $('[data-vr-hero-anh]');
    var nutVao = $('[data-vr-vao]'), chuTen = $('[data-vr-ten]');
    var ok = OngKinh(cv);
    var FOV = 56;
    var dang = 0, luot = 0;
    var canh = null, cu = null;          // cảnh đang xem / cảnh sắp mờ đi: {tex, yaw, pitch, fov}
    var tu = null;                       // chuyển động đang chạy
    var re = null;                       // chuột đang rê trên banner: {x, y} từ -1 đến 1
    var keo = null, da = 0, hienHero = true, chay = 0, truoc = 0;

    /* Tự chuyển cảnh sau 9 giây; đi hết một vòng, hoặc người xem tự bấm / kéo thì dừng */
    var tuChay = !tinh && !(navigator.connection && navigator.connection.saveData), daChuyen = 0, hen = 0;
    function dungTuChay() { tuChay = false; clearTimeout(hen); }
    function henChuyen() {
        clearTimeout(hen);
        if (!tuChay) return;
        var sau = diem[(dang + 1) % diem.length];
        if (ok && sau.pano) taiPano(sau.pano + '-nho').catch(function () {});
        hen = setTimeout(function () {
            if (!hienHero || document.hidden || re) return henChuyen();   // đang xem thì không tự đổi cảnh
            if (++daChuyen >= diem.length) tuChay = false;
            chonDiem(dang + 1, 1);
        }, 9000);
    }

    /* Tên địa điểm: từng từ trượt ra, từ mới trượt vào theo chiều bấm */
    function doiTen(ten, chieu) {
        var cu = chuTen.querySelector('.vr-ten-moi');
        chuTen.querySelectorAll('.vr-ten-cu').forEach(function (x) { x.remove(); });
        var moi = document.createElement('span'); moi.className = 'vr-ten-moi';
        ten.split(' ').forEach(function (tu, i) {
            var o = document.createElement('span'); o.textContent = tu; o.style.setProperty('--i', i);
            if (i) moi.appendChild(document.createTextNode(' '));
            moi.appendChild(o);
        });
        if (!cu) { cu = document.createElement('span'); cu.textContent = chuTen.textContent; }
        chuTen.textContent = '';
        chuTen.style.setProperty('--c', chieu);
        if (!tinh) { cu.className = 'vr-ten-cu'; cu.setAttribute('aria-hidden', 'true'); chuTen.appendChild(cu); }
        chuTen.appendChild(moi);
    }

    function chonDiem(i, chieu) {
        i = (i + diem.length) % diem.length;
        if (i === dang && canh) return;
        dang = i;
        var d = diem[i];
        nutVao.href = d.url;
        doiTen(d.ten, chieu || 1);
        hienCanh(d);
        toiCard(i);
    }

    function hienCanh(d) {
        var l = ++luot;
        var anhThuong = function () {
            if (l !== luot) return;
            cv.classList.remove('is-on');
            anhNen.src = d.anh;
            henChuyen();
        };
        if (!ok || !d.pano) return anhThuong();
        taiPano(d.pano + '-nho').then(function (bm) {
            if (l !== luot) return;
            vaoCanh(ok.nap(bm), d);
            /* Có bản nhẹ rồi mới thay bản nét, đỡ chờ */
            var tietKiem = navigator.connection && navigator.connection.saveData;
            if (tietKiem || ok.max < 4096 || hero.clientWidth * Math.min(devicePixelRatio, 2) < 700) return;
            /* Màn lớn / màn nét cao: bản 6144px (avif). Máy không đọc được avif hoặc màn nhỏ: bản 4096px */
            var canNet = ok.max >= 8192 && hero.clientWidth >= 1000 && hero.clientHeight * Math.min(devicePixelRatio, 1.75) / FOV > 8;
            var lay = canNet ? taiPano(d.pano + '-net', '.avif').catch(function () { return taiPano(d.pano); }) : taiPano(d.pano);
            return lay.then(function (net) {
                delete khoAnh[d.pano]; delete khoAnh[d.pano + '-net'];
                if (l !== luot || !canh) return;
                var x = canh.tex; canh.tex = ok.nap(net); ok.bo(x); net.close && net.close();
                veLai();
            }).catch(function () { /* giữ bản nhẹ */ });
        }).catch(anhThuong);
    }

    function vaoCanh(tex, d) {
        var dauTien = !canh;
        if (cu) ok.bo(cu.tex);
        cu = canh;
        da = 0;
        canh = { tex: tex, yaw: d.huong, pitch: d.nghieng, fov: FOV };
        if (tinh) tu = null;
        else if (dauTien) tu = { t0: 0, dai: 3000, em: emHai, a: { yaw: d.huong - 150, pitch: -90, fov: 262 }, b: { yaw: d.huong, pitch: d.nghieng, fov: FOV } };
        else tu = { t0: 0, dai: 1500, em: emRa, a: { yaw: d.huong - 34, pitch: -34, fov: 150 }, b: { yaw: d.huong, pitch: d.nghieng, fov: FOV } };
        if (tinh && cu) { ok.bo(cu.tex); cu = null; }
        cv.classList.add('is-on');
        henChuyen();
        truoc = 0; veLai();
    }

    function veLai() { if (!chay) chay = requestAnimationFrame(khung); }
    function khung(now) {
        chay = 0;
        if (!canh || !hienHero || document.hidden) { truoc = 0; return; }
        var dt = truoc ? Math.min(now - truoc, 60) : 16; truoc = now;
        var tron = 1;
        if (tu) {
            if (!tu.t0) tu.t0 = now;
            var p = kep((now - tu.t0) / tu.dai, 0, 1), e = tu.em(p);
            ['yaw', 'pitch', 'fov'].forEach(function (k) { canh[k] = tu.a[k] + (tu.b[k] - tu.a[k]) * e; });
            tron = kep((now - tu.t0) / 520, 0, 1);
            if (cu) cu.fov += dt * 0.03;
            if (p >= 1) tu = null;
        } else if (!keo) {
            canh.yaw += da * dt; da *= Math.pow(0.995, dt);
            if (re) {
                canh.yaw += re.x * dt * 0.011;
                canh.pitch += (diem[dang].nghieng - re.y * 14 - canh.pitch) * Math.min(1, dt * 0.003);
            } else if (!tinh) canh.yaw += dt * 0.0022;
        }
        if (cu && tron >= 1) { ok.bo(cu.tex); cu = null; }
        ok.ve(canh.tex, canh, cu && cu.tex, cu, tron, Math.min(devicePixelRatio, 1.75));
        if (!tinh || tu || cu || keo || Math.abs(da) > 0.002) veLai(); else truoc = 0;
    }

    cv.addEventListener('pointerdown', function (e) {
        if (!canh || e.button) return;
        dungTuChay();
        tu = null; da = 0;
        canh.fov = FOV; canh.pitch = kep(canh.pitch, -55, 55);
        keo = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        cv.setPointerCapture(e.pointerId); cv.classList.add('is-keo'); veLai();
    });
    cv.addEventListener('pointermove', function (e) {
        if (!keo) return;
        var s = FOV / cv.clientHeight, dx = (keo.x - e.clientX) * s, dy = (e.clientY - keo.y) * s;
        canh.yaw += dx; canh.pitch = kep(canh.pitch + dy, -55, 55);
        da = tinh ? 0 : kep(dx / Math.max(e.timeStamp - keo.t, 8), -0.25, 0.25);
        keo = { x: e.clientX, y: e.clientY, t: e.timeStamp }; veLai();
    });
    ['pointerup', 'pointercancel'].forEach(function (n) {
        cv.addEventListener(n, function () { keo = null; cv.classList.remove('is-keo'); veLai(); });
    });
    /* Rê chuột (không cần kéo): ảnh nhìn theo hướng chuột, càng gần mép xoay càng nhanh */
    if (!tinh) {
        hero.addEventListener('pointermove', function (e) {
            if (e.pointerType !== 'mouse') return;
            var r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1;
            re = { x: x * Math.abs(x), y: kep((e.clientY - r.top) / r.height * 2 - 1, -1, 1) };
        });
        hero.addEventListener('pointerleave', function () { re = null; });
    }
    root.querySelectorAll('[data-vr-doi]').forEach(function (b) {
        b.addEventListener('click', function () { dungTuChay(); chonDiem(dang + +b.dataset.vrDoi, +b.dataset.vrDoi); });
    });

    addEventListener('resize', veLai);

    /* ---------- Card: trỏ vào thì ảnh thành ô cửa 360 ---------- */
    var o = document.createElement('canvas'); o.className = 'vr-o-canvas'; o.setAttribute('aria-hidden', 'true');
    var ok2 = null, thu2 = false, tex2 = null, goc2 = null, cardNay = null, raf2 = 0, cu2 = 0, dich = { x: 0, y: 0 }, batDau = 0;
    function moCard(c) {
        if (cardNay === c || tinh || !c.dataset.pano) return;
        dongCard(); cardNay = c;
        if (!thu2) { thu2 = true; ok2 = OngKinh(o); }
        if (!ok2) return;
        taiPano(c.dataset.pano + '-nho').then(function (bm) {
            if (cardNay !== c) return;
            c.querySelector('.vr-anh').appendChild(o);
            ok2.bo(tex2); tex2 = ok2.nap(bm);
            goc2 = { yaw: (+c.dataset.huong || 0), pitch: diem[+c.dataset.vrCard].nghieng, fov: 170 };
            dich = { x: 0.35, y: 0 }; batDau = cu2 = 0;
            raf2 = requestAnimationFrame(khung2);
        }).catch(function () { /* giữ ảnh thường */ });
    }
    function dongCard() { cardNay = null; cancelAnimationFrame(raf2); o.classList.remove('is-on'); }
    function khung2(now) {
        if (!cardNay) return;
        if (!batDau) { batDau = now; requestAnimationFrame(function () { if (cardNay) o.classList.add('is-on'); }); }
        var dt = cu2 ? Math.min(now - cu2, 60) : 16; cu2 = now;
        goc2.fov = 170 - 88 * emRa(kep((now - batDau) / 1100, 0, 1));
        goc2.yaw += dich.x * dt * 0.034;
        goc2.pitch += (diem[+cardNay.dataset.vrCard].nghieng - dich.y * 24 - goc2.pitch) * Math.min(1, dt * 0.005);
        ok2.ve(tex2, goc2, null, null, 1, Math.min(devicePixelRatio, 1.5));
        raf2 = requestAnimationFrame(khung2);
    }
    var coChuot = matchMedia('(hover: hover)').matches;
    cards.forEach(function (c) {
        if (coChuot) {
            c.addEventListener('pointerenter', function () { moCard(c); });
            c.addEventListener('pointermove', function (e) {
                var r = c.querySelector('.vr-anh').getBoundingClientRect();
                dich = { x: (e.clientX - r.left) / r.width * 2 - 1, y: kep((e.clientY - r.top) / r.height * 2 - 1, -1, 1) };
            });
            c.addEventListener('pointerleave', dongCard);
        }
        c.addEventListener('focus', function () { if (c.matches(':focus-visible')) moCard(c); });
        c.addEventListener('blur', dongCard);
    });
    /* Điện thoại: card đang hiện trọn trong dải thì ảnh tự xoay */
    var luoi = $('[data-vr-luoi]'), dangMo = false;   // dangMo: đã bấm Xem tất cả
    if (!coChuot && !tinh && matchMedia('(max-width: 639px)').matches && !(navigator.connection && navigator.connection.saveData)) {
        var ioCard = new IntersectionObserver(function (es) {
            if (!dangMo) es.forEach(function (e) {
                var c = e.target.querySelector('[data-vr-card]');
                if (e.intersectionRatio >= 0.95) moCard(c); else if (cardNay === c) dongCard();
            });
        }, { root: luoi, threshold: [0, 0.95] });
        cards.forEach(function (c) { ioCard.observe(c.parentNode); });
    }

    /* ---------- Dải card trượt ngang ---------- */
    var nutLat = root.querySelectorAll('[data-vr-lat]'), tuTruot = false;   // tuTruot: người xem đã tự trượt dải
    function truot(x) { luoi.scrollTo({ left: x, behavior: tinh ? 'auto' : 'smooth' }); }
    function xemNut() {
        nutLat[0].disabled = luoi.scrollLeft < 4;
        nutLat[1].disabled = luoi.scrollLeft > luoi.scrollWidth - luoi.clientWidth - 4;
    }
    nutLat.forEach(function (b) {
        b.addEventListener('click', function () {
            tuTruot = true;
            var li = cards[0].parentNode, buoc = cards[1] ? cards[1].parentNode.offsetLeft - li.offsetLeft : li.offsetWidth;
            truot(luoi.scrollLeft + b.dataset.vrLat * buoc * Math.max(1, Math.round(luoi.clientWidth / buoc)));
        });
    });
    ['wheel', 'touchstart', 'focusin'].forEach(function (n) { luoi.addEventListener(n, function () { tuTruot = true; }, { passive: true }); });
    luoi.addEventListener('scroll', xemNut, { passive: true });
    addEventListener('resize', xemNut);
    xemNut();
    /* Xem tất cả / Thu gọn */
    var nutXem = $('[data-vr-xem]');
    nutXem.addEventListener('click', function () {
        dangMo = !dangMo;
        dongCard();
        luoi.querySelectorAll('img').forEach(function (m) { m.loading = 'eager'; });   // xổ ra là có ảnh ngay
        /* Giữ nguyên chiều cao banner, nếu không nó co lại nhường chỗ cho lưới */
        hero.style.flex = dangMo ? '0 0 ' + hero.offsetHeight + 'px' : '';
        luoi.classList.toggle('is-mo', dangMo);
        nutXem.setAttribute('aria-expanded', String(dangMo));
        nutXem.firstElementChild.textContent = dangMo ? 'Thu gọn' : 'Xem tất cả';
        if (!dangMo) { luoi.scrollLeft = 0; scrollTo({ top: 0, behavior: tinh ? 'auto' : 'smooth' }); }
        xemNut();
    });
    /* Banner sang nơi khác thì dải trượt tới card đó, trừ khi người xem đang tự trượt */
    function toiCard(i) {
        if (tuTruot || dangMo) return;
        var li = cards[i].parentNode, trai = li.offsetLeft - cards[0].parentNode.offsetLeft;
        if (trai < luoi.scrollLeft - 4 || trai + li.offsetWidth > luoi.scrollLeft + luoi.clientWidth) truot(trai);
    }

    /* ---------- Dừng vẽ khi banner khuất ---------- */
    new IntersectionObserver(function (es) { hienHero = es[0].isIntersecting; if (hienHero) veLai(); }).observe(hero);
    document.addEventListener('visibilitychange', veLai);

    hienCanh(diem[0]);
})();
