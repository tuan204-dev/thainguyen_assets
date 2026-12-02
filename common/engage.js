/**
 * engage.js — đo hành vi đọc (cuộn, chú ý, nhấp) và đếm lượt xem TRANG CHUYÊN MỤC.
 *
 * Một tệp, hai đường ra hoàn toàn tách biệt — cố ý:
 *
 *   1. POST /v1/page-engagement  → analytics.event_page_engagements   (đo hành vi, ẩn danh)
 *   2. POST /v1/event-log        → analytics.event_logs / event_stats (ĐẾM VIEW chuyên mục)
 *
 * Đường 2 là con số TOÀ SOẠN NHÌN THẤY, đường 1 thì không. Chúng dùng endpoint khác nhau, khoá
 * điều khiển khác nhau (`data-cat-view` vs `data-sample`), và một cái hỏng không kéo cái kia theo.
 *
 * ═══ VÌ SAO LÀ FILE RIÊNG, KHÔNG PHẢI THÊM VÀO common.js ═══
 * `common.js` được hơn 80 layout nạp; một lỗi trong đó là lỗi TOÀN SITE. File riêng thì hỏng cũng
 * chỉ hỏng phần đo. Nhúng bằng đúng cách GA4 được nhúng: một thẻ <script async> trong <head>, nên
 * `site-go` KHÔNG bị sửa một dòng nào.
 *
 * ═══ NÚT ĐIỀU KHIỂN NẰM TRÊN THẺ SCRIPT, KHÔNG NẰM TRONG FILE ═══
 *   <script defer src=".../engage.js?v=20260909"
 *           data-api="https://api-public.baothainguyen.vn"
 *           data-sample="1" data-nosnippet></script>
 *
 * ⚠ `defer` chứ KHÔNG phải `async`: #page_info là phần tử ĐẦU TIÊN của <body>, ngay sau thẻ này.
 *   `async` được chạy ngay khi tải xong, tức có thể chạy TRƯỚC khi khối đó tồn tại.
 *
 * ⛔ `data-cat-view="1"` là OPT-IN. Trang chủ / tìm kiếm / tag cũng mang category_id, nên chốt
 *   trong mã KHÔNG phân biệt được chúng — đó là việc của danh sách cho phép ở tầng layout.
 *
 *   ⚠ 09/09/2026: TRANG CHỦ ĐÃ ĐƯỢC BẬT CÓ CHỦ Ý (264/255 tiếng Việt + 243/298 EN + 291/295 CN
 *   + 267/269 KR) theo yêu cầu toà soạn. Hệ quả đã biết và đã chấp nhận: chuyên mục "Trang chủ"
 *   (cate 5855) đứng đầu bảng xếp hạng lượt xem bằng toàn bộ lưu lượng trang chủ. ĐỪNG "sửa"
 *   ngược lại vì tưởng là dán nhầm. Vẫn để "0" ở: tìm kiếm, tag, /trang-chu-v2/ (281/278),
 *   dhd_home (279) và mọi layout BÀI CHI TIẾT (bài đã do portlet event_count id 36 đếm).
 *
 * (Không có data-rec / data-rec-sample / data-rrweb trong bản này — xem khối cuối tệp.)
 *
 * ⛔ Đây chỉ là KHUYẾN NGHỊ. Trang đã nằm trong page-cache của site-go vẫn chạy bản cũ, nên nút
 * tắt THẬT nằm ở server. Cờ ở đây chỉ để không phải chờ cache.
 *
 * ═══ BỐN CỬA BAIL CỨNG (áp cho CẢ HAI đường) ═══
 *  1. không đọc được cả article_id lẫn category_id  (404 / RSS / textlink tự loại)
 *  2. đường dẫn xem trước (/preview, /p, /p/m) hoặc URL có ?token=
 *  3. doNotTrack hoặc globalPrivacyControl
 *  4. payload đo hành vi KHÔNG BAO GIỜ chứa location.href, document.referrer hay query string
 *
 * Cửa số 2 quan trọng hơn vẻ ngoài: trang xem trước KHÔNG áp publish gate, nên đo ở đó là đo bản
 * nháp — và là một đường rò token xem trước vào nhật ký đo lường.
 */
(function () {
    'use strict';

    // ⚠ `document.currentScript` CHỈ đúng khi đọc đồng bộ ở thân script. Trong một callback nó là
    // null, nên phải chộp NGAY ở đây — trước bất kỳ lệnh hoãn nào bên dưới.
    var self = document.currentScript;
    if (!self) {
        var all = document.querySelectorAll('script[src*="engage.js"]');
        self = all.length ? all[all.length - 1] : null;
    }
    if (!self) return;

    // ── Cửa 3: tín hiệu riêng tư. Đây là tín hiệu DUY NHẤT tồn tại trong stack này ──
    if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;

    // ── Cửa 2: xem trước ──
    var path = location.pathname;
    // ⚠ Danh sách này phải khớp `isPreviewRoute` trong site-go/internal/router/proxy.go — kể cả
    // `/pv`, hiện chưa gắn nhưng đã được khai ở đó. Hai danh sách nằm ở hai repo khác nhau, sau
    // một CDN cache 30 ngày; lệch nhau là đo nhầm bản nháp và ghi token xem trước vào nhật ký.
    if (path === '/p' || path === '/pv' || path === '/preview' ||
        path.indexOf('/p/') === 0 || path.indexOf('/pv/') === 0 ||
        path.indexOf('/preview/') === 0 || location.search.indexOf('token=') >= 0) return;

    /**
     * ⭐ HOÃN TỚI KHI #page_info TỒN TẠI — đây là chỗ bản đầu tiên suýt hỏng im lặng.
     *
     * Đã đo trên layout thật của Thái Nguyên (09/09/2026): `</head>` kết thúc ở byte 3575 của
     * layout 253 và `<portlet name="cate_page_info">` bắt đầu ở 3636 — tức `#page_info` là thứ
     * ĐẦU TIÊN trong <body>, nằm NGAY SAU thẻ script này. Với `async`, trình duyệt được phép chạy
     * script ngay khi tải xong, và một tệp 4 KB lấy từ cache đĩa thì gần như luôn xong trước khi
     * bộ phân tích cú pháp đi hết phần còn lại của trang.
     *
     * Bản không hoãn sẽ đọc `getElementById('page_info')` ra null, bail ở cửa 1, và KHÔNG ghi gì —
     * không lỗi, không log, không dấu vết. Triệu chứng duy nhất là một bảng số liệu trống, thứ
     * không phân biệt được với "chưa có lưu lượng".
     */
    if (!document.getElementById('page_info') && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    function boot() {

    // ── Ngữ cảnh trang, lấy từ khối #page_info đã có sẵn ─────────────────────────────────
    //
    // ⚠ HAI DẠNG, và cả hai đều đang chạy thật — đã đo 08/09/2026:
    //   · thainguyen: thuộc tính trên chính khối  → <div id="page_info" data-article-id="123">
    //   · cms_dev:    phần tử con mang giá trị    → <div id="page_info"><div id="article_id">123</div>
    // Chỉ đọc một dạng là ở tenant kia script bail ở cửa 1 và KHÔNG ghi gì. Nên đọc cả hai.
    var info = document.getElementById('page_info');

    /**
     * ⛔ PHẠM VI TRA CỨU LÀ MỘT CHỐT AN TOÀN, KHÔNG PHẢI CHI TIẾT CÀI ĐẶT.
     *
     * Khi #page_info TỒN TẠI, chỉ được tra BÊN TRONG nó. Bản trước rơi thẳng ra
     * `document.getElementById(key)` khi thuộc tính rỗng — mà trên Thái Nguyên trang chuyên mục
     * LUÔN có `data-article-id` RỖNG, nên nhánh đó chạy trên MỌI lượt xem chuyên mục.
     *
     * Từ khi thân script hoãn tới DOMContentLoaded, toàn bộ <body> đã dựng xong lúc tra. Chỉ cần
     * một portlet danh sách bài render `<div id="article_id">` là trang chuyên mục bị đọc thành
     * trang BÀI ⇒ bộ đếm chuyên mục im lặng vĩnh viễn VÀ hành vi đọc bị gán nhầm sang bài đó.
     * Đo 09/09/2026 trên /rao-vat/: hiện 0 phần tử như vậy — nên đây là bẫy chưa nổ, không phải
     * lỗi đang chảy máu. Bịt vì nó rẻ và vì triệu chứng của nó là một bảng trống.
     */
    function readInfo(key) {
        if (info) {
            var attr = info.getAttribute('data-' + key.replace(/_/g, '-'));
            if (attr !== null && attr !== '') return attr;
            // Dạng cms_dev: phần tử CON mang giá trị. Vẫn nằm TRONG khối.
            var kid = info.querySelector ? info.querySelector('#' + key) : null;
            return kid ? (kid.textContent || '').trim() : '';
        }
        // Không có #page_info: đây là lối DUY NHẤT được phép tra toàn tài liệu.
        var el = document.getElementById(key);
        return el ? (el.textContent || '').trim() : '';
    }

    var articleId = parseInt(readInfo('article_id'), 10);
    var categoryId = parseInt(readInfo('category_id'), 10);

    // ── Cửa 1 ──
    var targetType, targetId;
    if (articleId > 0) { targetType = 'ARTICLE'; targetId = articleId; }
    else if (categoryId > 0) { targetType = 'CATEGORY'; targetId = categoryId; }
    else return;

    // `data-api` trên chính thẻ script được ưu tiên (luôn có); `#page_info` là bản dự phòng —
    // cùng nguồn mà portlet event_count đang dùng, và cũng đọc được cả hai dạng.
    var api = (self.getAttribute('data-api') || readInfo('public_api_url') || '').replace(/\/+$/, '');
    if (!api) return;

    // ═══════════════════════════════════════════════════════════════════════════════════════
    // ĐƯỜNG 2 — ĐẾM LƯỢT XEM TRANG CHUYÊN MỤC  (POST /v1/event-log)
    // ═══════════════════════════════════════════════════════════════════════════════════════
    //
    // ⭐ CHẠY TRƯỚC CỔNG LẤY MẪU, CÓ CHỦ Ý. `data-sample` làm thưa phép ĐO HÀNH VI, nhưng đây là
    // một BỘ ĐẾM: hạ nó xuống 0,1 thì lượt xem chuyên mục cũng tụt còn một phần mười, và không có
    // gì trên màn hình nói rằng con số đã bị chia. Hai khoá, hai ý nghĩa, không được dính nhau.
    //
    // ⛔ Trang BÀI đã do portlet `event_count` (id 36) đếm rồi. Bỏ chốt `targetType==='CATEGORY'`
    // là đếm đôi MỌI lượt xem bài của toà soạn.
    countCategoryView();

    function countCategoryView() {
        if (self.getAttribute('data-cat-view') !== '1') return;
        if (targetType !== 'CATEGORY') return;

        // Chỉ trang 1. `/xa-hoi/?page=2` là cùng một chuyên mục được cuộn tiếp, không phải một
        // lượt xem mới — đếm nó là thưởng điểm cho chuyên mục nào có nhiều trang nhất.
        // Chặn theo hướng DƯƠNG: chỉ đếm khi đây là trang gốc của chuyên mục. Bản trước chỉ
        // nhìn đúng tham số `page` trong query string, nên `?page_index=2` hay `/xa-hoi/trang-2`
        // vẫn đếm — thưởng điểm cho chuyên mục nào nhiều trang nhất.
        var pg = /[?&](?:page|p|trang|page_index)=(\d+)/i.exec(location.search);
        if (pg && parseInt(pg[1], 10) !== 1) return;
        if (/\/(?:trang|page)[-/]\d+\/?$/i.test(path)) return;

        setTimeout(function () {
            // Tab mở ngầm (mở-trong-tab-mới, khôi phục phiên) không phải một lượt đọc.
            if (document.visibilityState === 'hidden') return;

            // ⚠ DÙNG CHUNG khoá 'user_id' với portlet `event_count`, và dùng ĐÚNG bộ sinh của nó.
            // Lệch bộ sinh thì cùng một bạn đọc mang hai danh tính giữa trang bài và trang chuyên
            // mục — `count(DISTINCT anon_id)` phồng lên mà không ai biết vì sao.
            var uid = '';
            try {
                uid = localStorage.getItem('user_id') || '';
                if (!uid) {
                    uid = 'user_' + Math.random().toString(36).slice(2, 11);
                    localStorage.setItem('user_id', uid);
                }
            } catch (e) {
                // Chế độ riêng tư chặn localStorage. Vẫn đếm — bộ đếm này đo LƯỢT XEM, không đo
                // người; bỏ qua họ là ngầm giảm số của chuyên mục theo cấu hình trình duyệt.
                uid = 'user_' + Math.random().toString(36).slice(2, 11);
            }

            var headers = { 'Content-Type': 'application/json' };
            var dept = readInfo('department_id');
            if (dept) headers['x-department-id'] = dept;

            try {
                fetch(api + '/v1/event-log', {
                    method: 'POST',
                    headers: headers,
                    body: JSON.stringify({
                        target_id: targetId,
                        target_type: 'CATEGORY',
                        event_type: 'VIEW',
                        anon_id: uid
                        // ⛔ KHÔNG gửi sub_target_id: trên hàng ARTICLE nó CHỞ category_id, nên
                        // đặt nó ở đây làm hỏng chính phép thống kê "bài theo chuyên mục".
                    })
                })['catch'](function () {});
            } catch (e) { /* rời trang giữa chừng */ }
        }, 3000);
    }

    // ═══════════════════════════════════════════════════════════════════════════════════════
    // ĐƯỜNG 1 — ĐO HÀNH VI  (POST /v1/page-engagement)
    // ═══════════════════════════════════════════════════════════════════════════════════════

    var sample = parseFloat(self.getAttribute('data-sample'));
    if (isNaN(sample)) sample = 1;
    if (sample < 1 && Math.random() >= sample) return;

    // ── Trạng thái tích luỹ ─────────────────────────────────────────────────────────────
    var DECILES = 10;
    var attention = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var engaged = 0, rage = 0, dead = 0, sent = false;
    var lastInput = Date.now();
    var lastX = 0, lastY = 0, lastAt = 0, burst = 0;
    /**
     * Đáy màn hình xa nhất từng thấy, tính bằng PX; chỉ quy ra % lúc gửi, theo chiều cao CUỐI.
     * Bản cũ giữ % tính lúc cuộn và khởi đầu bằng 0: ai không cuộn bị ghi 0 dù đã thấy màn đầu
     * (15,6% lượt bài trên mobile ở TN, 12/2026), còn trang dài ra sau đó (ảnh, quảng cáo nạp
     * muộn) thì % cũ bị thổi phồng.
     */
    var maxBottom = 0;

    function docHeight() {
        var b = document.body, e = document.documentElement;
        return Math.max(b ? b.scrollHeight : 0, e ? e.scrollHeight : 0, 1);
    }

    function markInput() { lastInput = Date.now(); }

    function reach() {
        var b = (window.pageYOffset || 0) + (window.innerHeight || 0);
        if (b > maxBottom) maxBottom = b;
    }
    reach();

    /**
     * ── Khối = phần tử mang `data-portlet` (site-go gắn cho MỌI portlet, không phải sửa gì) ──
     * Khoá = mã portlet, thêm `#n` khi mã lặp lại lần thứ n — đánh số theo thứ tự tài liệu, ĐẾM
     * CẢ khối ẩn, giống hệt script vẽ khối ở trang mẫu của admin (api `BLOCK_REPORTER`); lệch
     * cách đánh số là tô màu nhầm khối. Neo theo khối thì bài dài hay ngắn vẫn cùng một khối,
     * khác lưới ô cũ chia theo % chiều cao từng trang.
     * Trình duyệt không có IntersectionObserver thì bỏ hẳn trường `blocks` (không gửi `{}`), để
     * lượt đó không vào mẫu số của các tỷ lệ khối.
     */
    var IO = window.IntersectionObserver;
    var bEls = IO && document.querySelectorAll ? document.querySelectorAll('[data-portlet]') : [];
    var bKey = [], bOn = [], bStat = {}, nth = {};
    for (var k = 0; k < bEls.length; k++) {
        var code = bEls[k].getAttribute('data-portlet') || '';
        nth[code] = (nth[code] || 0) + 1;
        bKey.push(nth[code] > 1 ? code + '#' + nth[code] : code);
    }
    if (bEls.length) {
        var io = new IO(function (list) {
            for (var j = 0; j < list.length; j++) bOn[[].indexOf.call(bEls, list[j].target)] = list[j].isIntersecting;
        });
        for (k = 0; k < bEls.length; k++) io.observe(bEls[k]);
    }
    // bStat[khoá] = [giây khối nằm trong màn hình, số cú nhấp vào khối]; i = -1 (không phải khối) thì bỏ.
    function bump(i, f) {
        var key = bKey[i];
        if (key) (bStat[key] || (bStat[key] = [0, 0]))[f]++;
    }

    // ── Chú ý: 1 Hz, KHÔNG rAF, KHÔNG mousemove ────────────────────────────────────────
    // Một `setInterval` mỗi giây là thứ rẻ nhất trả lời được "người đọc đang nhìn đoạn nào".
    // rAF chạy 60 lần/giây để trả lời cùng câu hỏi, còn theo dõi mousemove thì vừa tốn vừa
    // dựng lại được quỹ đạo con trỏ — thứ bảng dữ liệu này cố ý không chứa.
    function tick() {
        if (document.visibilityState !== 'visible') return;
        if (Date.now() - lastInput > 30000) return;   // tab mở nhưng người đã bỏ đi
        engaged++;
        var vh = window.innerHeight || 0;
        var i = Math.floor((((window.pageYOffset || 0) + vh / 2) / docHeight()) * DECILES);
        if (i < 0) i = 0; if (i >= DECILES) i = DECILES - 1;
        if (attention[i] < 255) attention[i]++;
        // Khối "được thấy" giây này khi lộ ra từ một nửa trở lên, hoặc phủ nửa màn hình (khối
        // cao hơn hai màn hình không bao giờ lộ được một nửa). Chỉ đo khối IO báo đang giao màn
        // hình, nên mỗi giây chỉ vài lần getBoundingClientRect.
        for (i = 0; i < bEls.length; i++) {
            if (!bOn[i]) continue;
            var r = bEls[i].getBoundingClientRect();
            var shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
            if (shown > 0 && shown * 2 >= Math.min(r.height, vh)) bump(i, 0);
        }
    }
    var timer = setInterval(tick, 1000);

    // ── Độ sâu cuộn: passive; chỉ đọc pageYOffset/innerHeight nên không cần tiết lưu ──────
    function onScroll() { markInput(); reach(); }
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('keydown', markInput, { passive: true });
    addEventListener('touchstart', markInput, { passive: true });

    /**
     * Nhấp KHÔNG PHẢN HỒI = trúng chỗ không phải link/nút/ô nhập VÀ trong 1 giây sau đó trang
     * không đổi gì: không đổi DOM, không cuộn, không bôi chọn chữ, không rời trang. Bản cũ đếm
     * mọi cú nhấp không trúng link (chạm vào chữ, ảnh mở bằng JS…) nên ~13–15% lượt bài có
     * "nhấp chết". MutationObserver chỉ bật trong 1 giây sau cú nhấp đó. Thiếu nó thì đếm như cũ.
     */
    function watchDead() {
        var MO = window.MutationObserver;
        if (!MO) { dead++; return; }
        var y0 = window.pageYOffset || 0, changed = false;
        var mo = new MO(function () { changed = true; });
        mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
        setTimeout(function () {
            mo.disconnect();
            if (!changed && !sent && (window.pageYOffset || 0) === y0 && !('' + window.getSelection())) dead++;
        }, 1000);
    }

    // ── Nhấp/chạm: MỘT listener uỷ quyền ở pha capture ─────────────────────────────────
    // Pha capture để không bị một handler nào đó gọi stopPropagation làm mất.
    addEventListener('click', function (ev) {
        markInput();
        var t = ev.target;
        if (t && t.closest) bump([].indexOf.call(bEls, t.closest('[data-portlet]')), 1);

        // Nhấp liên tục: ≥3 cú trong 1 giây, cú sau cách cú trước dưới 30 px.
        var x = ev.clientX || 0, y = ev.clientY || 0, now = Date.now();
        if (now - lastAt < 1000 && Math.abs(x - lastX) < 30 && Math.abs(y - lastY) < 30) {
            if (++burst === 3) rage++;   // đúng MỘT lần cho mỗi cụm, không cộng dồn mãi
        } else {
            burst = 1;
        }
        lastX = x; lastY = y; lastAt = now;

        if (t && t.closest && !t.closest('a,button,input,select,textarea,label,[role=button],[onclick]')) watchDead();
    }, true);

    // ── Gửi ─────────────────────────────────────────────────────────────────────────────
    function device() {
        var w = window.innerWidth || 0;
        if (w > 0 && w < 768) return 'm';
        if (w >= 768 && w < 1024) return 't';
        return 'd';
    }

    /**
     * Nguồn vào, gói trong ĐÚNG MỘT KÝ TỰ.
     * ⚠ `document.referrer` đầy đủ là URL trang trước của một người cụ thể. Nó không rời khỏi
     * trình duyệt; chỉ phân loại của nó thì có.
     */
    function referrerKind() {
        var r = document.referrer;
        if (!r) return 'd';
        var host = '';
        try { host = new URL(r).hostname; } catch (e) { return 'o'; }
        if (host === location.hostname) return 'i';
        if (/(^|\.)(google|bing|yahoo|duckduckgo|coccoc|yandex|baidu)\./i.test(host)) return 's';
        return 'o';
    }

    function send() {
        if (sent) return;
        sent = true;
        clearInterval(timer);
        reach();
        var depth = Math.round((maxBottom / docHeight()) * 100);
        // Tối đa 60 khối — server cũng cắt lần nữa, đây chỉ để beacon khỏi phình. Không có IO
        // thì `blocks` là undefined ⇒ JSON.stringify bỏ hẳn trường.
        var blocks = IO && {}, n = 0;
        for (var key in bStat) if (n++ < 60) blocks[key] = bStat[key];

        var payload = {
            target_type: targetType,
            target_id: targetId,
            // Chỉ có nghĩa trên hàng ARTICLE ("bài này thuộc chuyên mục nào"). Trên hàng
            // CATEGORY nó chỉ lặp lại target_id, khiến `WHERE sub_target_id = X` gộp nhầm lượt
            // xem TRANG chuyên mục vào hành vi đọc BÀI của chuyên mục đó.
            sub_target_id: (targetType === 'ARTICLE' && categoryId > 0) ? categoryId : null,
            device: device(),
            vw: Math.round((window.innerWidth || 0) / 10),
            vh: Math.round((window.innerHeight || 0) / 10),
            page_h: docHeight(),
            engaged_sec: engaged > 1800 ? 1800 : engaged,
            max_depth: depth > 100 ? 100 : depth,
            attention: attention,
            blocks: blocks || undefined,
            rage: rage,
            dead: dead,
            referrer_kind: referrerKind()
        };

        // `text/plain` là CỐ Ý: nó biến request thành "CORS simple", nên trình duyệt gửi thẳng
        // không cần preflight — và một beacon lúc rời trang thì không còn thời gian cho hai
        // vòng request. Cùng khuôn với site-go/internal/report.
        var url = api + '/v1/page-engagement';
        var body = new Blob([JSON.stringify(payload)], { type: 'text/plain' });
        if (navigator.sendBeacon && navigator.sendBeacon(url, body)) return;
        try {
            fetch(url, { method: 'POST', body: body, keepalive: true,
                headers: { 'Content-Type': 'text/plain' } })['catch'](function () {});
        } catch (e) { /* rời trang giữa chừng — không có gì để cứu, và cũng không cần */ }
    }

    // ⛔ KHÔNG dùng `beforeunload`: chỉ cần đăng ký nó là trang mất quyền vào bfcache, tức là
    // đổi hiệu năng điều hướng của bạn đọc để lấy một con số đo lường. `pagehide` +
    // `visibilitychange` phủ đủ mọi đường rời trang, kể cả chuyển sang app khác trên di động.
    /**
     * ⚠ GIỚI HẠN ĐÃ BIẾT, CỐ Ý KHÔNG SỬA Ở TẦNG NÀY — "ẩn tab rồi quay lại".
     *
     * Bạn đọc di động mở bài, đọc 4 giây, nhận thông báo, chuyển sang app khác (hidden ⇒ gửi
     * engaged_sec≈4), rồi quay lại đọc tiếp 3 phút: ba phút đó KHÔNG được ghi, vì `sent` đã đóng.
     *
     * Vì sao không mở khoá như trường hợp bfcache: một lần khôi phục bfcache là một LƯỢT XEM MỚI
     * (bạn đọc bấm Back và trang hiện lại), còn quay lại tab thì vẫn là CÙNG một lượt xem. Mở
     * khoá ở đây sẽ sinh hàng thứ hai cho cùng một lượt xem, mà `event_engagement_daily.pageviews`
     * lại ĐẾM SỐ HÀNG ⇒ số lượt xem phồng lên một cách thầm lặng (nay là `event_engagement_layout_daily`).
     *
     * Sửa đúng chỗ là ở TẦNG DỮ LIỆU (cho phép nhiều đoạn cho một lượt xem, rồi cộng
     * `engaged_sec` và lấy `max()` của `max_depth` lúc gộp) — một quyết định về ý nghĩa của bảng,
     * không phải một quyết định của tệp này. Cho tới lúc đó: `engaged_sec` là THỜI GIAN ĐỌC TỚI
     * LẦN RỜI MẮT ĐẦU TIÊN, không phải tổng thời gian đọc. Đừng đọc nó như tổng.
     */
    addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') send();
    });
    addEventListener('pagehide', send);

    /**
     * ⭐ bfcache: trang được KHÔI PHỤC nguyên trạng và script KHÔNG chạy lại.
     *
     * Lối đọc phổ biến nhất của một tờ báo là "chuyên mục → bài → Back → bài khác → Back". Mỗi
     * lần Back, `pagehide` đã bắn ⇒ `sent = true` và `timer` đã bị huỷ. Không mở khoá ở đây thì
     * MỌI lần quay lại đều không đo được gì: không giây đọc, không độ sâu, không cú nhấp — và
     * triệu chứng chỉ là những con số thấp một cách khó hiểu, không phải một lỗi.
     *
     * `persisted === true` mới là khôi phục bfcache; lần tải đầu cũng bắn `pageshow` nhưng với
     * persisted=false, và mở khoá ở đó sẽ nhân đôi hàng ngay lập tức.
     *
     * Đặt lại TOÀN BỘ bộ tích luỹ, không chỉ cờ `sent`: giữ lại số cũ thì hàng thứ hai cộng dồn
     * cả quãng đọc đã gửi một lần rồi.
     *
     * ⛔ CỐ Ý không đụng bộ đếm view chuyên mục: portlet `event_count` bên trang BÀI cũng không
     * đếm lại sau bfcache (script không chạy lại), nên đếm lại ở đây sẽ làm số chuyên mục và số
     * bài không còn so sánh được với nhau.
     */
    addEventListener('pageshow', function (ev) {
        if (!ev || !ev.persisted) return;
        sent = false;
        engaged = 0; maxBottom = 0; rage = 0; dead = 0; burst = 0;
        bStat = {};
        for (var i = 0; i < DECILES; i++) attention[i] = 0;
        reach();
        lastInput = Date.now();
        clearInterval(timer);
        timer = setInterval(tick, 1000);
    });

    // ═══════════════════════════════════════════════════════════════════════════════════════
    // ⛔ GHI PHIÊN (rrweb): CỐ Ý KHÔNG CÓ TRONG BẢN CỦA THÁI NGUYÊN
    // ═══════════════════════════════════════════════════════════════════════════════════════
    //
    // Bản `tcanm-assets/common/engage.js` có móc nạp rrweb; bản này thì không, và đó là một
    // QUYẾT ĐỊNH chứ không phải một thiếu sót lúc chép tệp.
    //
    // Ba lý do, xếp theo sức nặng:
    //
    //  1. ⛔ CỔNG CỦA CON NGƯỜI CHƯA MỞ. Hồ sơ DPIA (NĐ 13/2023 Điều 24) còn là bản thảo chưa ký
    //     và trang thông báo riêng tư chưa đăng. Ghi phiên chép lại CÂY DOM, nên ảnh chụp đầu
    //     tiên serialise cả tên và nội dung bình luận của những ĐỘC GIẢ KHÁC — họ không phải chủ
    //     thể của phiên đó và không có cách nào biết. Đây là báo Đảng cấp tỉnh thuộc sở hữu nhà
    //     nước; đó là rủi ro pháp lý, không phải rủi ro kỹ thuật.
    //
    //  2. Mã không bật được thì là mã chết. `data-rec="0"` ở cả 90 layout, và cổng thật nằm ở
    //     server (`engagement_settings.record_enabled`, mặc định false). Giữ lại nghĩa là mọi bạn
    //     đọc tải ~1,2 KB cho một nhánh không thể chạy.
    //
    //  3. Nó vừa đẩy tệp vượt ngân sách byte (5.361 B > 5.120 B). Cổng đó tự viết sẵn câu trả
    //     lời: "vượt trần lần nữa thì TÁCH TỆP, đừng nâng trần."
    //
    // ⇒ Ngày DPIA được ký, hãy thêm lại thành MỘT TỆP RIÊNG chỉ nạp khi trúng mẫu — đừng nhét
    //   ngược vào đây. Bản đầy đủ còn nguyên trong `tcanm-assets` để chép sang.

    } // end boot
})();
