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

Chrome reads manifest.json to learn which files to run. The tiny background worker open.js listens for the toolbar click. review.html and review.css provide the two panels. examples.mjs maps exact source text to fixed choices. This makes it possible to check the interface without paying for a model or sharing drafts. Unknown text gets no edit.

review.mjs takes a snapshot when you request review. It checks the current editor, example, revision and exact text again before writing. Any input invalidates the old session without analysing keystrokes. Preview and Apply use the same function to build text from approved choices. Read-only fields offer manual copy. A real site needs a separate content script to perform these checks inside the target page.

## Developer checks

From v2 run `node --test tests/core.test.mjs` and `python tests/browser.py` with Node 24, Python 3.12, Playwright and Chromium on PATH. Add --screenshot for review.png. The first suite mocks the toolbar API and checks allowed files and patch combinations. The second serves the page in memory and blocks unexpected requests. It simulates the visibility event because headless tabs can remain visible together. Complete steps 2–7 in a browser that permits unpacked extensions to verify real toolbar and tab behaviour.
