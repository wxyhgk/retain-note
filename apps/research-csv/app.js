const limit = 512 * 1024;
const data = window.retainnote.data;
const fileInput = document.querySelector('#file');
const duplicates = document.querySelector('#duplicates');
const summary = document.querySelector('#summary');
const report = document.querySelector('#report');
const body = report.tBodies[0];
const error = document.querySelector('#error');
const issues = {
	header: '表头缺失、留空或有重复列',
	'required-column': '缺少必填列',
	'row-width': '列数与表头不同',
	'empty-data': '没有数据记录',
	'non-empty': '值为空',
	unique: '计算编号重复',
	number: '值不是有限数字',
	integer: '值不是整数',
};
let batch = null;

async function load() {
	batch = await data.readJson('batch');
	duplicates.checked = batch?.value.checkDuplicates ?? true;
	body.replaceChildren();
	report.hidden = true;
	summary.textContent = batch ? batch.value.name : '尚未导入 CSV';
	if (!batch) return;
	const response = await fetch('/api/retainnote/apps/research-csv/csv-preflight', { cache: 'no-store' });
	const result = await response.json();
	if (!response.ok) throw new Error(result.error);
	if (result?.revision !== batch.revision) throw new Error('批次已在另一个窗口修改，请重新打开小程序。');
	summary.textContent = `${batch.value.name} · ${result.rows} 条记录 · ${result.issueCount ? `${result.issueCount} 项问题` : '检查通过'}${result.truncated ? '（仅显示前 100 项）' : ''}`;
	for (const { row, column, code } of result.issues) {
		const tr = body.insertRow();
		for (const value of [row, column ?? '—', issues[code] ?? code]) tr.insertCell().textContent = String(value);
	}
	report.hidden = result.issues.length === 0;
}

async function update(task) {
	fileInput.disabled = duplicates.disabled = true;
	error.hidden = true;
	try {
		await task();
	} catch (cause) {
		duplicates.checked = batch?.value.checkDuplicates ?? true;
		error.textContent = cause.message;
		error.hidden = false;
	} finally {
		fileInput.disabled = false;
		duplicates.disabled = !batch;
	}
}

async function save(value) {
	const { revision } = await data.writeJson('batch', value, batch?.revision ?? null);
	batch = { value, revision };
	await load();
}

fileInput.addEventListener('change', () => {
	const file = fileInput.files[0];
	fileInput.value = '';
	if (!file) return;
	void update(async () => {
		if (file.size > limit) throw new Error('CSV 超过 512 KiB');
		const csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
		await save({ name: file.name, csv, checkDuplicates: duplicates.checked });
	});
});

duplicates.addEventListener('change', () => {
	void update(() => save({ ...batch.value, checkDuplicates: duplicates.checked }));
});

void update(load);
