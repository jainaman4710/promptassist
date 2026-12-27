# PromptAssist V2 • Local review preview

Use invented text only. The toolbar opens a self-contained practice tab. Four exact examples exercise the controls. No AI, website access, developer reporting, storage or Send action. This version cannot review your ChatGPT composer. Closing the tab loses its state. Changing the example or pressing Reset replaces the practice draft.

## Try it in desktop Chrome

1. Extract the preview ZIP once to a permanent folder. In the source tree use only **v2/extension**. The repository root contains the older V1 extension.
2. Visit `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select **extension**, the folder directly containing manifest.json. Use a separate test profile with no other PromptAssist version enabled. Respect managed browser restrictions.
3. Open the puzzle-piece menu and choose **PromptAssist · Local preview**. Pin it for easier access. Click the extension to open the practice tab.
4. In **Regional sales**, press **Review & enhance**. Choose **After returns**. Apply stays disabled until you check the proposed sentence. Change the answer to see approval clear. Check one sentence and apply. Only that sentence should appear once.
5. In **Budget correction**, choose only the typo and the travel sentence. Compare the preview with the original. OLS, the quoted $400, the correction to $900 and the comparison group stay intact. The unverified label stays out. Apply once.
6. Review **Dataset trends** and **Delegated choice**. Expect no suggestions. Type an invented edit during review. The review expires. Review the edited draft again and expect partial coverage.
7. Start a new review, select an edit, switch tabs and return. Expect an expired review and an untouched draft. Also try Keep original and Cancel. Neither should write.
8. Disable or remove the preview at chrome://extensions. For an approved update, replace files in the same folder and press Reload.

## How it works

Chrome reads manifest.json to learn which files to run. The tiny background worker open.js listens for the toolbar click. review.html and review.css provide the two panels. examples.mjs maps exact source text to fixed choices. This makes it possible to check the interface without paying for a model or sharing drafts. Other text goes through the limited offline checks in local.mjs.

review.mjs takes a snapshot when you request review. It checks the current editor, example, revision and exact text again before writing. Any input invalidates the old session without analysing keystrokes. Preview and Apply use the same function to build text from approved choices. Read-only fields offer manual copy. A real site needs a separate content script to perform these checks inside the target page.

## Developer checks

From v2 run `node --test tests/core.test.mjs` and `python tests/browser.py` with Node 24, Python 3.12, Playwright and Chromium on PATH. Add --screenshot for review.png. The first suite mocks the toolbar API and checks allowed files and patch combinations. The second serves the page in memory and blocks unexpected requests. It simulates the visibility event because headless tabs can remain visible together. Complete steps 2–7 in a browser that permits unpacked extensions to verify real toolbar and tab behaviour.

## Try the chat composer

Select **Chat composer** under Editor. This uses an editable area like a chat box. Both practice chats start with the same example so you can check that matching words alone never grant permission. Switching practice chats resets the draft to the selected example. Use invented text only.

1. Choose Budget correction. Turn on **Simulate a slow review** and press Review & enhance. Within two seconds, type in the draft or switch practice chats. The old review should expire.
2. Turn the delay off. Review again, select just the spelling correction and apply. **Undo changes** restores the original. A manual edit, navigation or new review clears that one-step undo.
3. Switch between Plain text and Chat composer. The words carry over but approvals expire.

The editor adapter in editor.mjs checks the original document's editor, chat, address, revision and source immediately before writing. It handles a textarea or an editable area containing plain text. For nested formatting it offers manual copy to avoid losing structure. The simulation runs in one extension page. There is no content script on an outside website. A real chat editor still requires separate integration and verification.

## Try a new draft

Replace the draft with this invented request and click Review & enhance.

> Plesae summarise the proposal. Write at least 300 and at most 100 words.

The local reviewer flags the impossible word range and offers a correction to the first word. The checkbox starts empty. Applying the correction preserves both numbers for you to resolve. Undo restores the original. A partial review only checks a few English opening typos and paired minimum and maximum word counts in a single instruction. It can miss issues and cannot determine intent. No provider is connected.

## Separate host test

Run `python tests/host.py` with the same dependencies. Playwright supplies a synthetic HTML page in memory. Chromium runs the test content script in an isolated JavaScript world that shares the page DOM. The simulated extension message channel accepts a review request and a one-use approval for a specific proposal. It never accepts replacement text from a caller. Only the current editor is read. The test checks two tabs, navigation, conversation identity, host rejection, independent Send and zero unexpected network requests. Verification checks immediately and again after 150 ms. Later changes and actual Chrome extension messaging remain unverified. The host fixture and listener are outside the unpacked extension.

## Reviewer validation

reviewer.mjs accepts one small JSON reply containing a request ID and a list of issue codes. Only codes available for that draft can pass. The extension owns the actual wording and the user decides which changes to apply. Preview and Apply use the same validated result. A timed-out, malformed or unavailable review leaves local checks available and reports partial coverage. There is no retry.

The practice responder runs in memory for the four fixed examples only. All other drafts take the local path. No remote model is configured. The tests establish which replies the interface accepts. They cannot show whether a future model will identify the right issue.
