# Get your Workbench Bots

The starter team has four focused roles. Each recipient adds their own copies in their own Grok Bot account. No project files, account sessions, conversation history or credentials from the publisher are included.

## Add the templates

Open a starter below, inspect its description, then choose **Add to Grok Bot** if you agree to the provider's third-party Bot terms. Repeat only for the roles you want. The [template catalog](../bots/templates.json) also records these links and their profile hashes.

| Bot | Best first assignment |
| --- | --- |
| **[Add Research](https://x.ai/bot/6SgIaeo7NYBGrKGPRoTwE)** | Check supplied public sources and return cited facts and uncertainty. |
| **[Add Systems](https://x.ai/bot/kcMHwterc33F-1FjGGnP3)** | Map dependencies, assumptions, failure cases and useful verification. |
| **[Add Design](https://x.ai/bot/wbLs8l_Xpej3rH9ewWycd)** | Improve clarity and usability without claiming unperformed testing. |
| **[Add Critic](https://x.ai/bot/WccXiAjk8dxdQvLtPqpAA)** | Challenge unsupported claims and identify missing evidence. |

These templates contain neutral descriptions and instructions. They have no bundled skills, routines, plugins, private memories or scheduled tasks. The public catalog records the description hash and the date the landing page was checked. Provider availability and terms can change.

If a link is unavailable, an administrator disables template sharing, or you prefer to inspect all text first, use the copyable setup below. A working Grok Bot account is required in either case; no subscription or credits are included.

## Copyable setup

Open [setup-team.txt](../prompts/setup-team.txt), copy the full text and paste it into an existing Bot in your own account. It asks the Bot to create or reuse the four exact names, apply their supplied descriptions, create an **Agent Workbench** group and report the result. It asks for no account, billing or permission changes.

The JSON in `bots/catalog.json` is our readable catalog format. It is **not** an undocumented native import file. If your app cannot create Bots from the setup request, create each Bot manually and paste the description from `bots/*.md`.

After adding individual template copies, either create the group manually with the four Bots or ask an existing Bot: “Create a group named Agent Workbench using the existing Workbench Research, Workbench Systems, Workbench Design and Workbench Critic Bots. Reuse exact matches; do not create duplicates or start work.”

## Check the setup

1. Confirm each name and full description matches [the role catalog](../bots/catalog.json).
2. Confirm no unexpected skills, routines, attachments or plugins were added. Do not grant extra permissions to make this starter task work.
3. Confirm the group contains the intended roles. Keep the coordinator and final reviewer as separate responsibilities in your workflow.
4. Start with public information. Bots within your own account may share that account's cloud computer and sessions; they are not separate security sandboxes.

## Run the first task

Copy [first-task.txt](../prompts/first-task.txt), replace its two public source URL placeholders and set the requested task details. Send it to **Workbench Research**. The intended sequence is Research → Systems → Design → Critic, with a group delta before each explicit handoff and no acknowledgment loop.

Read the actual group transcript. Check that the task ID, named sources, acceptance criteria and deadline survive each handoff. Stop the task if a Bot exceeds its scope, starts a loop or reaches the budget. Prompts specify the limits; they do not enforce remote concurrency or turn counts.

The final output is a candidate. Have your independent lead reviewer verify citations and claims against the original criteria. Run code or interface checks in your own project when relevant. The local `npm run demo` is an offline state-machine example, not a test of your new Grok Bot copies.

## Change or remove a role

Edit your own copies and keep your catalog and prompts consistent. Shared template updates do not establish that your existing copy changed; inspect it. You can remove unused Bots or the group through the app's normal controls. No recurring task needs to be stopped for this starter kit because none is created.

Official references: [Grok Bot overview](https://cursor.com/docs/grok-bot) and [working with Bots and sharing templates](https://cursor.com/docs/grok-bot/work).
