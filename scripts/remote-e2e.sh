#!/bin/zsh
# The browser tests (Chromium) on two machines at once: most on a Linux one with many cores, the code sent there by
# rsync; those that need the Mac here, side by side. The whole run in about 6 minutes, against 20 or more on the Mac
# alone; what fails is run again a few at a time, and only what fails then too is a failure. Results: test-results-remote/ (with e2e.log) from there; test-results/ and test-results-mac.log here.
#
#   RETAINNOTE_TEST_HOST=<ssh host> scripts/remote-e2e.sh            the whole suite, split
#   RETAINNOTE_TEST_HOST=<ssh host> scripts/remote-e2e.sh <args…>    only there: spec files, --repeat-each, -g …
#
#   E2E_WORKERS   RetainNotes side by side there (default 24); 6 here, as the config says
#
# Needs there: node in ~/.local/retainnote-node, Playwright's headless Chromium with its system libraries, and inotify
# limits raised (fs.inotify.max_user_instances, max_user_watches): two dozen RetainNotes each watch their folders.
# WebKit stays on the Mac: Linux's WebKit is not the one RetainNote.app shows.
set -uo pipefail
host=${RETAINNOTE_TEST_HOST:-}
[[ -n $host ]] || { echo 'set RETAINNOTE_TEST_HOST to the ssh host to run on' >&2; exit 2; }
workers=${E2E_WORKERS:-24}
root=$(git rev-parse --show-toplevel)
dir=retainnote-test
cd "$root"

# What only passes on the Mac: changes on disk seen by its file events (Linux's recursive fs.watch misses them), ⌘
# shortcuts (Ctrl on Linux), text laid out by its fonts.
mac_only=(
	tests/e2e/block-drag-inside.spec.ts tests/e2e/code-block-box.spec.ts tests/e2e/database-block.spec.ts
	tests/e2e/disk.spec.ts tests/e2e/jobs.spec.ts tests/e2e/link-ends.spec.ts tests/e2e/long-article-parts.spec.ts
	tests/e2e/page-tree.spec.ts tests/e2e/recognize.spec.ts tests/e2e/typing.spec.ts tests/e2e/widgets.spec.ts
)

remote() {
	rsync -az --delete \
		--exclude=node_modules --exclude=.retainnote-cache --exclude=.studio-cache --exclude=.retainnote-local.json --exclude=.studio-local.json --exclude=.retainnote-settings.json --exclude=.studio-settings.json \
		--exclude=.retainnote-jobs.json --exclude=.studio-jobs.json --exclude=.retainnote-trash --exclude=.studio-trash \
		--exclude=test-results --exclude=test-results-remote --exclude=playwright-report \
		--exclude='tools/*/target' --exclude=tools/retainnote-app/gen --exclude=third_party/siyuan --exclude=.DS_Store \
		--exclude=.deps-sum --exclude=e2e.log \
		"$root/" "$host:$dir/" || return 1
	local args=${(j: :)${(q)@}}
	ssh "$host" "set -o pipefail; export PATH=\$HOME/.local/retainnote-node/bin:\$PATH; cd ~/$dir || exit 1
		# Dependencies again only when the lockfiles changed.
		sum=\$(cat package-lock.json third_party/milkdown/pnpm-lock.yaml | sha1sum)
		if [ \"\$sum\" != \"\$(cat .deps-sum 2>/dev/null)\" ]; then
			npm ci --registry=https://registry.npmmirror.com --no-audit --no-fund >/dev/null &&
			(cd third_party/milkdown && npx -y --registry=https://registry.npmmirror.com pnpm@11.18.0 install --frozen-lockfile --registry=https://registry.npmmirror.com >/dev/null) &&
			echo \"\$sum\" > .deps-sum || exit 1
		fi
		rm -rf test-results
		# Two dozen RetainNotes, each with its watchers and a Vite: more open files than the 1024 a shell is given.
		ulimit -n 65536
		E2E_ISOLATED=1 E2E_WORKERS=$workers nice -n 10 npx playwright test -c tests/e2e/playwright.config.ts --reporter=line $args > e2e.log 2>&1 && exit 0
		# What failed, again a few at a time: what only fails under the load of the whole run passes then.
		echo '── again, 4 at a time' >> e2e.log
		E2E_ISOLATED=1 E2E_WORKERS=4 nice -n 10 npx playwright test -c tests/e2e/playwright.config.ts --reporter=line --last-failed >> e2e.log 2>&1"
	local code=$?
	rm -rf "$root/test-results-remote"
	rsync -az "$host:$dir/test-results/" "$root/test-results-remote/" 2>/dev/null
	scp -q "$host:$dir/e2e.log" "$root/test-results-remote/e2e.log" 2>/dev/null
	return $code
}

summary() {
	sed -E 's/\x1b\[[0-9;]*[A-Za-z]//g' "$1" | grep -aE '^── |^\s+[0-9]+ (passed|failed|flaky|skipped|did not run)|^\s+tests/e2e/.*›'
}

if (($#)); then
	remote "$@"
	code=$?
	summary "$root/test-results-remote/e2e.log"
	exit $code
fi

# Everything else there, the Mac's here, at once.
there=(${(f)"$(ls tests/e2e/*.spec.ts)"})
there=(${there:|mac_only})
remote "${there[@]}" &
remote_job=$!
# Its log beside test-results/, which Playwright empties as it starts.
env -u E2E_WORKERS E2E_ISOLATED=1 npx playwright test -c tests/e2e/playwright.config.ts --reporter=line "${mac_only[@]}" > test-results-mac.log 2>&1
here=$?
if ((here)); then
	echo '── again, 2 at a time' >> test-results-mac.log
	E2E_ISOLATED=1 E2E_WORKERS=2 npx playwright test -c tests/e2e/playwright.config.ts --reporter=line --last-failed >> test-results-mac.log 2>&1
	here=$?
fi
wait $remote_job
there_code=$?
echo "── there ($host)"; summary "$root/test-results-remote/e2e.log"
echo "── here (the Mac)"; summary test-results-mac.log
((here == 0 && there_code == 0))
