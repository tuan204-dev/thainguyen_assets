/* Sinh ../index.html (bản xem local) từ vr360_dia_diem.ejs, để bản local và portlet CMS dùng chung một nguồn.
   Chạy: bun vr360/desktop/cms/build_local.ts */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const day = dirname(fileURLToPath(import.meta.url));
const ejs = await Bun.file(join(day, 'vr360_dia_diem.ejs')).text();

// Trình dịch EJS tối thiểu: chỉ cần <% %> và <%= %>
let ma = 'let __o="";';
let vt = 0;
for (const m of ejs.matchAll(/<%(=?)([\s\S]*?)%>/g)) {
    ma += `__o+=${JSON.stringify(ejs.slice(vt, m.index))};`;
    ma += m[1] ? `__o+=__e(${m[2]});` : `${m[2]}\n`;
    vt = m.index! + m[0].length;
}
ma += `__o+=${JSON.stringify(ejs.slice(vt))};return __o;`;
const thoat = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;');
const than = new Function('VR_ASSET', '__e', ma)('.', thoat);

// Chân trang = portlet `footer` đang chạy của thainguyen (bản chụp, chỉ để xem local; trên CMS layout gọi thẳng portlet)
const chan = await Bun.file(join(day, 'footer_thainguyen.html')).text();

await Bun.write(
    join(day, '../index.html'),
    `<!doctype html>
<html lang="vi">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Khám phá Thái Nguyên 360°</title>
    <link rel="icon" href="./images/logo-thai-nguyen.webp" />
    <link rel="stylesheet" href="../../common/style/fonts-roboto-vn.css" />
    <link rel="stylesheet" href="../../home/desktop/output.css" />
    <link rel="stylesheet" href="../../common/style/fonts-merriweather-vn.css" />
    <link rel="stylesheet" href="../../common/style/fonts-inter-vn.css" />
    <link rel="stylesheet" href="./custom.css" />
</head>
<body>
${than}
${chan}
<script src="./script/vr360.js" defer></script>
</body>
</html>
`,
);
// Nội dung portlet vr360_dia_diem cho CMS: CSS nằm trong portlet, JS vào ô external_javascript
const css = await Bun.file(join(day, '../custom.css')).text();
const dau = ejs.indexOf('%>') + 2;
await Bun.write(join(day, 'out/content.ejs'), `${ejs.slice(0, dau)}\n<style data-portlet="vr360_dia_diem">\n${css}</style>${ejs.slice(dau)}`);
await Bun.write(join(day, 'out/external.js'), await Bun.file(join(day, '../script/vr360.js')).text());
console.log('Đã ghi index.html và cms/out/');
