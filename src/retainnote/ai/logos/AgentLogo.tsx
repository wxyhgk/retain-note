import { agentLogo } from './agent-logos';

/**
 * An AI's logo (agent-logos.ts, codeg's): an image, its light-on-dark copy in the dark theme (ai-panel.css); an AI
 * with none, the first letter of its name in a small square. `named`: it stands for the AI (no name beside it: the chat
 * list's lines), its name said on hover and read aloud; otherwise left unread.
 */
export function AgentLogo({ id, name, className = '', named = false }: { id: string; name: string; className?: string; named?: boolean }) {
	const logo = agentLogo(id);
	const said = named ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true as const };
	if (!logo) {
		return (
			<span className={`agent-logo is-letter ${className}`} {...said}>
				{[...name.trim()][0]?.toUpperCase() ?? '?'}
			</span>
		);
	}
	return (
		<span className={`agent-logo ${className}`} {...said}>
			{/* The dark copy first: in the dark theme it hides the light one after it (ai-panel.css, no :has()). */}
			{logo.dark && <img className="agent-logo-dark" src={logo.dark} alt="" draggable={false} />}
			<img className="agent-logo-light" src={logo.light} alt="" draggable={false} />
		</span>
	);
}
