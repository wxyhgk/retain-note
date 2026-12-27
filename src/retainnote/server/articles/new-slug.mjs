/** A folder name for a new page (`note-<date>-<time>`, numbered when taken), as the RetainNote makes them. */
export const freeSlug = (taken) => {
	const two = (value) => String(value).padStart(2, '0');
	const now = new Date();
	const wanted = `note-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
	let slug = wanted;
	for (let number = 2; taken.has(slug); number += 1) slug = `${wanted}-${number}`;
	return slug;
};
