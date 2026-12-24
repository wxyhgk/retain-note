import JSZip from 'jszip';
import * as XLSX from 'xlsx';

/** Minimal workbook + DrawingML parts. Every byte comes from this fixture. */
export async function chartWorkbook(options: { kinds?: string[]; formula?: string; missing?: boolean; broken?: boolean } = {}): Promise<Uint8Array> {
	const { kinds = ['barChart', 'lineChart', 'pieChart'], formula = "'Series A'!$B$2:$B$4", missing, broken } = options;
	const book = XLSX.utils.book_new();
	const data = XLSX.utils.aoa_to_sheet([['Day', 'Count'], ['Mon', 3], ['Tue', 7], ['Wed', 5]]);
	data['!rows'] = [{}, {}, { hidden: true }];
	data['!cols'] = [{ wpx: 66 }, { wpx: 75 }, { hidden: true }];
	if (missing) data.B2 = { t: 'n', f: 'A2+1' };
	XLSX.utils.book_append_sheet(book, data, 'Series A');
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Other']]), 'Other');
	const zip = await JSZip.loadAsync(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
	const schema = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
	const rel = (id: number, type: string, target: string) => `<Relationship Id="rId${id}" Type="${schema}/${type}" Target="${target}"/>`;
	const rels = (rows: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows}</Relationships>`;
	const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
	zip.file('xl/worksheets/sheet1.xml', sheet.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'));
	zip.file('xl/worksheets/_rels/sheet1.xml.rels', rels(rel(1, 'drawing', '../drawings/drawing1.xml')));
	zip.file('xl/drawings/_rels/drawing1.xml.rels', rels(kinds.map((_, i) => rel(i + 1, 'chart', '../charts/chart' + (i + 1) + '.xml')).join('')));
	const rows = kinds.map((kind, i) => {
		const chart = `<c:chartSpace xmlns:c="urn:chart" xmlns:a="urn:text"><c:chart>
			<c:title><c:tx><c:rich><a:p><a:r><a:t>Count &amp; day</a:t></a:r></a:p></c:rich></c:tx></c:title>
			<c:plotArea><c:${kind}><c:ser><c:tx><c:strRef><c:f>'Series A'!$B$1</c:f></c:strRef></c:tx>
			<c:cat><c:strRef><c:f>'Series A'!$A$2:$A$4</c:f></c:strRef></c:cat>
			<c:val><c:numRef><c:f>${formula}</c:f></c:numRef></c:val></c:ser></c:${kind}></c:plotArea>
		</c:chart></c:chartSpace>`;
		zip.file('xl/charts/chart' + (i + 1) + '.xml', broken && i === 0 ? '<bad>' : chart);
		const marker = (col: number, row: number) => `<xdr:col>${col}</xdr:col><xdr:row>${row}</xdr:row>`;
		const row = 4 + 12 * i;
		const tag = i ? 'twoCellAnchor' : 'oneCellAnchor';
		return `<xdr:${tag}><xdr:from>${marker(0, row)}</xdr:from>${i ? '<xdr:to>' + marker(6, row + 11) + '</xdr:to>' : '<xdr:ext cx="2667000" cy="1714500"/>'}
			<xdr:graphicFrame><a:graphic><a:graphicData><c:chart r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame>
			<xdr:clientData/></xdr:${tag}>`;
	});
	zip.file('xl/drawings/drawing1.xml', `<xdr:wsDr xmlns:xdr="urn:drawing" xmlns:a="urn:graphic" xmlns:c="urn:chart" xmlns:r="${schema}">${rows.join('')}</xdr:wsDr>`);
	return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
