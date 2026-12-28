// The request that people copy and give to their own AI, so that the AI installs the app, asks the first questions and
// opens the plan. It says what will be asked and what will run, because an AI is right to refuse a command that it only
// finds "instructions" behind. The details are in the form that `setup` prints. See setupGuide in core/prompts.ts.
import { t } from './i18n.ts';
import { DOWNLOAD, REPOSITORY, SITE } from './text.ts';

const ask = () => t('Ask me what you need for the form, one question at a time and in my language: which language I speak, which one I want to learn, what for, and where I get stuck. I answer in my own words.');
const end = () => t('Save the form the way it describes. That also puts an icon on my desktop and opens the app. Then tell me in a few words how to begin.');
const rules = () => t('Before you do something on my computer, say in simple words what it is. Never ask me for a password or a key. If you cannot run programs on my computer, tell me, and send me to {page}.', { page: SITE });

/** For somebody who does not have the app yet. The website shows it, and README.md holds the English one. */
export const installRequest = () => [
  t('Install Learn With Your Agent on this computer and set it up for me. It is a free, open source app for learning a language by speaking it: {page}', { page: REPOSITORY }),
  '',
  `1. ${t('Download the newest version and unpack it into a new folder in my home folder. This is the file for Windows: {file}. On a Mac the name ends in {mac}, on an older Mac with an Intel chip in {intel}, and on Linux in {linux}.', { file: `${DOWNLOAD}-windows.zip`, mac: '-mac.zip', intel: '-mac-intel.zip', linux: '-linux.zip' })}`,
  `2. ${t('In that folder, run "{windows}". On a Mac and on Linux it is "{other}". It prints the form with the settings of the app.', { windows: '.\\start.cmd setup', other: './start.command setup' })}`,
  `3. ${ask()}`,
  `4. ${end()}`,
  '',
  rules(),
].join('\n');

/** For somebody who has the app open already. `command` belongs to this computer, see setupCommand in server/setup.ts. */
export const setupRequest = (command: string) => [
  t('Set up Learn With Your Agent for me. The app is already on this computer. It is free, open source and for learning a language by speaking it: {page}', { page: REPOSITORY }),
  '',
  `1. ${t('Run this command. It prints the form with the settings of the app:')}`,
  command,
  `2. ${ask()}`,
  `3. ${end()}`,
  '',
  rules(),
].join('\n');
