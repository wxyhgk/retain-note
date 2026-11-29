import { agentLogo } from './agent-logos';

/**
 * An AI's logo (agent-logos.ts, codeg's): an image, its light-on-dark copy in the dark theme (ai-panel.css); an AI
 * with none, the first letter of its name in a small square.
 */
export function AgentLogo({ id, name, className = '' }: { id: string; name: string; className?: string }) {
	const logo = agentLogo(id);
	if (!logo) {
		return (
			<span className={`agent-logo is-letter ${className}`} aria-hidden="true">
				{[...name.trim()][0]?.toUpperCase() ?? '?'}
			</span>
		);
	}
	return (
		<span className={`agent-logo ${className}`} aria-hidden="true">
			{/* The dark copy first: in the dark theme it hides the light one after it (ai-panel.css, no :has()). */}
			{logo.dark && <img className="agent-logo-dark" src={logo.dark} alt="" draggable={false} />}
			<img className="agent-logo-light" src={logo.light} alt="" draggable={false} />
		</span>
	);
}
