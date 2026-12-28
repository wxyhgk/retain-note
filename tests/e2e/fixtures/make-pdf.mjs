/** A small PDF of `pages` pages, each with its number on it. */
export function makePdf(pages = 2) {
	const kids = Array.from({ length: pages }, (_, index) => 4 + index * 2);
	const objects = [
		'<</Type/Catalog/Pages 2 0 R>>',
		`<</Type/Pages/Kids[${kids.map((id) => `${id} 0 R`).join(' ')}]/Count ${pages}>>`,
		'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
		...kids.flatMap((id, index) => {
			const text = `BT /F1 48 Tf 100 600 Td (Page ${index + 1}) Tj ET`;
			return [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${id + 1} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`];
		}),
	];
	let made = '%PDF-1.4\n';
	const at = objects.map((object, index) => {
		const start = made.length;
		made += `${index + 1} 0 obj${object}endobj\n`;
		return `${String(start).padStart(10, '0')} 00000 n \n`;
	});
	const table = made.length;
	return `${made}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
}
