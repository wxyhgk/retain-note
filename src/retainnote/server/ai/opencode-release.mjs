// @opencode/cli optional binaries. Pin the npm dist.integrity values here so that a
// mirror cannot supply both a different binary and a matching checksum.
// Update the version and all targets together after checking ACP compatibility.
export const OPENCODE_VERSION = '2.0.16';
export const OPENCODE_HASHES = Object.freeze({
	'darwin-arm64': 'sha512-WlzjaxNb/QY/nJk93AbFNmlxpb5YDdy/2/6FPLbd10QbrkYtfz1TmI6Y0sM3BASDOLG/yJ+0oBfj9OZ5fZ5rfA==',
	'darwin-x64': 'sha512-CdVCiYfFAOVXdt+DP0vrUqpDxJHzs/vGX8PNxfSPeJuw3lNmn/5JxeQC7dkasSm7FQFphNdU/2rkys38rGU6pA==',
	'darwin-x64-baseline': 'sha512-T+tKaSaDXMF9t0mNV3bflCQNeK5mAdqnDBHsisT+9AHYztsyoRr2oeVrR5bjMC5PeyxTJLYrlLVUTOkbgFyUFA==',
	'linux-arm64': 'sha512-BThpExec9wEIhC4U9iRY/jWecM8bVOVuYw2YTYYZ/qNn2r/RljDG2flngDmCZFM1cC6miu2kqOgPkVnVeqaapQ==',
	'linux-arm64-musl': 'sha512-lL5nQm2PSahKKVLAiX0uSBuD+4AdP8CGjfr60tI69sYJ7xoEDfVw1kCuJY9SW0NMT4uBso1gkD8StYttBHXYMw==',
	'linux-x64': 'sha512-BVmvVddA7c4VhSXgTiGtZB9pU+xTyFgsd56KkvQoYMydqy8xfzPGu9BRwQVCG/RTxGhRAwda/MYEWarddscIUg==',
	'linux-x64-baseline': 'sha512-gux35kDqrnl41h41d4xudIN/fab/7hfBlLtYb3dbSdCC+bhwL1TmD9M3PIMaeznya8tqra31HMyRkc7aeJFnYg==',
	'linux-x64-baseline-musl': 'sha512-CeD2oYHH/vR2jCs7CSJoWWWpvGMy5iNWWyy4BpjdjravfwjqcgbKgaVm9BABnAMlHPFJklz1upvPyfYk/nEaEw==',
	'linux-x64-musl': 'sha512-QUQQG8nwzROSwSX7NT3o4Dq8pSdxqBYLaBNVB7WBvpkylg7eTbMtPEQwYtEJHdNLprHkPkJJudZn1yHHMG+JdA==',
	'windows-arm64': 'sha512-zZqQ/yxkGuoVSRup4LXhOEN/4KhSSv4qS+sqsDdTpsD/4oMw7OkYIV+rQ4vdPeqGPmBK2OeevmBUndEUusBHmA==',
	'windows-x64': 'sha512-0Nia1Zq9dz/AUNhpXIcHG1rbIFH/17DH/l6NajfYEnv0clZ505BtqbsTZ0YpHoR0h+TpYQ6tkaGyrulS/FRwIQ==',
	'windows-x64-baseline': 'sha512-MyfEOA9Pzsx4yary0WcLrXhjsQjIOfaeq1ngmLxBpmTWV6EBmtL5VZ3t5IfDfULvBlxhdizQ/36DR3Wu1t7UgA==',
});
