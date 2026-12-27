import { useEffect, useState } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { settingsProblem } from '@blog/database/blocks.mjs';

/**
 * A database whose settings (its block's JSON) are broken: said so, its rows' pages untouched. In its own page, the
 * settings as they are written, to be mended (`save`: written back once they read); shown in another page, a way there.
 */
export function DatabaseBroken({ text = '', save, open }: { text?: string; save?(text: string): void; open?(): void }) {
	const [draft, setDraft] = useState(text);
	useEffect(() => setDraft(text), [text]);
	const problem = settingsProblem(draft) !== null || !draft.trim();
	return (
		<div className="db">
			<div className="db-empty" role="alert" data-database-broken>
				<p>{t('这个数据库的设置写坏了，读不出来，列和视图先不显示。每一行的页面都还在。')}</p>
				{save && (
					<textarea
						className="db-broken-text"
						aria-label={t('数据库的设置')}
						aria-invalid={problem}
						spellCheck={false}
						rows={Math.min(18, Math.max(6, draft.split('\n').length))}
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
					/>
				)}
				<div className="db-empty-actions">
					{save && (
						<button type="button" className="db-chip" data-database-mend disabled={problem} onClick={() => save(draft.trim())}>
							{problem ? t('还读不出来') : t('改好了，用它')}
						</button>
					)}
					{open && (
						<button type="button" className="db-chip" data-database-open-broken onClick={open}>
							{t('去它的页面里改')}
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
