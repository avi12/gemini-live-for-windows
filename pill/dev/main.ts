import { runWatchApp } from "#dev/attach/watch-app.ts";
import { runMock } from "#dev/mock/mock.ts";

const MOCK_ARGUMENT = "--mock";

const IS_MOCK = process.argv.includes(MOCK_ARGUMENT);

process.exit(await (IS_MOCK ? runMock() : runWatchApp()));
