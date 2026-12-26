import '../design.css';
import '../tokens.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, UsersRound } from 'lucide-react';
import { t } from '@blog/i18n/index.mjs';
import { PageChannel, nameKey } from './channel';
import { LivePage } from './LivePage';
import { mountGuest } from './guest-editor';

// The isolated guest has no workspace settings or theme bootstrap.
const theme = matchMedia('(prefers-color-scheme: dark)');
function followSystem() {
	document.documentElement.dataset.theme = theme.matches ? 'dark' : 'light';
}
followSystem();
theme.addEventListener('change', followSystem);

function Join() {
	const [name, setName] = useState(localStorage.getItem(nameKey) || '');
	const [channel, enter] = useState<PageChannel>();
	if (channel) return <LivePage channel={channel} mountGuest={mountGuest} />;
	const token = location.hash.slice(1);
	return <div className="rn-live rn-center">
		<div className="rn-card">
			<div className="rn-line rn-dim"><UsersRound /> RetainNote</div>
			<h2>{t('加入共享页面')}</h2>
			{!token ? <p>{t('请打开页面所有者发来的完整链接。')}</p> : <form onSubmit={event => {
				event.preventDefault();
				localStorage.setItem(nameKey, name.trim());
				enter(new PageChannel({ token }, name.trim()));
			}}>
				<label>{t('显示名称')}<input autoFocus autoComplete="nickname" placeholder={t('其他成员将看到这个名字')} value={name} maxLength={32} onChange={e => setName(e.target.value)} /></label>
				<button className="rn-fill" disabled={!name.trim()}>{t('加入页面')}<ArrowRight /></button>
			</form>}
		</div>
	</div>;
}
createRoot(document.getElementById('share-root')!).render(<Join />);
