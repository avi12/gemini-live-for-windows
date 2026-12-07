import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConnectionMethod, PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { FAKE_EXTENSION_SETUP } from "@/pill/testing/fake-deps.ts";
import { createFakePill, report, settle } from "@/pill/testing/fake-pill.ts";

// A first run with no extension: a tap shows the pill, the Google engine waits for the browser's
// session (its start held), and the extension panel with its steps is up
async function inSetup({ hasApiKey = true }: { hasApiKey?: boolean } = {}) {
  const pill = createFakePill({ hasApiKey });
  const gate = Promise.withResolvers<void>();
  pill.prepareNextEngine({ gate: gate.promise });
  void pill.controller.onTrigger(KeyTrigger.TAP);
  await settle();
  report({
    listeners: pill.listeners.extension,
    value: true
  });

  await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
  await settle();
  return Object.assign(pill, { gate });
}

describe("no Chromium browser", () => {
  function reportChromium({ pill, isInstalled }: { pill: Awaited<ReturnType<typeof started>>; isInstalled: boolean }) {
    report({
      listeners: pill.listeners.chromium,
      value: isInstalled
    });
  }

  it("asks for a key or a browser when the last one goes, and won't open the extension's steps", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    reportChromium({
      pill,
      isInstalled: false
    });
    assert.equal(pill.controller.view()?.isChromiumMissing, true);
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
    assert.equal(pill.controller.view()?.extensionSetup, null);
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("offers the extension again once a browser is installed", async () => {
    const pill = await started();
    reportChromium({
      pill,
      isInstalled: false
    });
    reportChromium({
      pill,
      isInstalled: true
    });
    assert.equal(pill.controller.view()?.isChromiumMissing, false);
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
  });

  it("leaves the API key engine alone", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    reportChromium({
      pill,
      isInstalled: false
    });
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
  });
});

describe("the extension steps", () => {
  it("shows the steps after connecting, and hides them once it is no longer needed", async () => {
    const pill = await started();
    report({
      listeners: pill.listeners.extension,
      value: true
    });

    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    assert.equal(pill.calls.includes("beginExtensionSetup"), true);
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
    await settle();
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
    report({
      listeners: pill.listeners.extension,
      value: false
    });

    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("opens only the steps, not the browser's page, when the sideload row is pressed", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.calls.includes("beginExtensionSetup (no page)"), true);
    assert.equal(pill.calls.includes("beginExtensionSetup"), false);
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
  });

  it("keeps one way open at a time: the extension steps close the key box, and the key box the steps", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.isKeyPromptShown, false);
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("opens the steps from the menu while connected, and closes them on request", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
    await pill.controller.apply({ kind: PillActionKind.CLOSE_EXTENSION_STEPS });
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("puts copying the folder's path first while a screen reader runs, also one that starts later", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.extensionSetup?.isPathFirst, false);
    pill.world.isScreenReaderOn = true;
    for (const listener of pill.listeners.screenReader) {
      listener();
    }

    await settle();
    assert.equal(pill.controller.view()?.extensionSetup?.isPathFirst, true);
  });

  it("shows the pill and the extension panel on a first-run tap while the extension is missing", async () => {
    const pill = await inSetup();
    const view = pill.controller.view();
    assert.equal(view?.isShown, true);
    assert.equal(view?.isExtensionNeeded, true);
    assert.deepEqual(view?.extensionSetup, FAKE_EXTENSION_SETUP);
  });

  it("closes the setup once Gemini listens, back to the transcript", async () => {
    const pill = await inSetup();
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    pill.gate.resolve();
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.status, LiveStatus.LISTENING);
    assert.equal(view?.isExtensionNeeded, false);
    assert.equal(view?.extensionSetup, null);
    assert.equal(view?.isKeyPromptShown, false);
  });

  it("closes the setup when the engine reports listening", async () => {
    const pill = await inSetup();
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("asks for a key and drops the extension steps when switched to the API key from the setup", async () => {
    const pill = await inSetup({ hasApiKey: false });
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.engine, EngineKind.API_KEY);
    assert.equal(view?.status, LiveStatus.NEEDS_SETUP);
    assert.equal(view?.isKeyPromptShown, true);
    assert.equal(view?.isExtensionNeeded, false);
    assert.equal(view?.extensionSetup, null);
  });

  it("remembers the extension only once it has connected", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    report({
      listeners: pill.listeners.extension,
      value: false
    });

    await settle();
    assert.equal(pill.world.googleWay, ConnectionMethod.EXTENSION);
  });

  it("counts the extension as in use only while its link is there", async () => {
    const pill = await started();
    pill.world.googleWay = ConnectionMethod.EXTENSION;
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, null);

    report({
      listeners: pill.listeners.extensionLink,
      value: true
    });

    assert.equal(pill.controller.view()?.activeMethod, ConnectionMethod.EXTENSION);

    report({
      listeners: pill.listeners.extensionLink,
      value: false
    });

    assert.equal(pill.controller.view()?.activeMethod, null);
  });

  it("closes the extension steps and continues when an extension connects while they are open", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.notEqual(pill.controller.view()?.extensionSetup, null);

    report({
      listeners: pill.listeners.extensionLink,
      value: true
    });

    await settle();
    assert.equal(pill.controller.view()?.extensionSetup, null);
    assert.equal(pill.world.googleWay, ConnectionMethod.EXTENSION);
    assert.equal(pill.controller.view()?.engine, EngineKind.GOOGLE);
  });

  it("offers to continue on steps opened with the extension already linked, and a second browser connecting is no change while they are closed", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    report({
      listeners: pill.listeners.extensionLink,
      value: true
    });

    await settle();
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionLinked, true);
    assert.notEqual(pill.controller.view()?.extensionSetup, null);

    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.extensionSetup, null);
    assert.equal(pill.controller.view()?.engine, EngineKind.GOOGLE);
  });
});
