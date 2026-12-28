<script lang="ts">
  // The pill's surface: Gemini Live's own glow, drawn by its shader on a Direct3D panel every frame
  // while the pill shows. The panel sits under the pill's controls and is cut to the capsule.
  import { untrack } from "svelte";
  import { view } from "@/lib/view.svelte.ts";
  import { voice } from "@/lib/voice-level.svelte.ts";
  import { borealisLook, BorealisStage, SURFACE_COLORS } from "@/ui/glow/borealis-look.ts";
  import { BorealisMotion } from "@/ui/glow/borealis-motion.ts";
  import { BOREALIS_SHADER } from "@/ui/glow/borealis-shader.ts";
  import { createBorealisUniforms, packBorealisUniforms } from "@/ui/glow/borealis-uniforms.ts";
  import { REDUCED_MOTION_QUERY } from "@/ui/motion/motion.ts";
  import { GlowMode, LiveStatus } from "@gemini-live/protocol/view";
  import { SwapChainPanel } from "winui-svelte/components";
  import { createDirect3DContext } from "winui-svelte/direct3d";
  import type { Direct3DContext, RenderPipeline } from "winui-svelte/direct3d";
  import { mediaQuery } from "winui-svelte/window";

  // The pill's own fade, 0 to 1; and how far the fold has narrowed the capsule from the left, in DIPs
  // (read at draw time from the fold's clock, so the narrowing never waits on a reactive tick)
  const { alpha, leftInsetAt }: {
    alpha: number;
    leftInsetAt: (now: number) => number;
  } = $props();

  const MILLISECONDS_PER_SECOND = 1000;
  // A longer gap (the window was hidden, the thread busy) moves the glow on by this much at most
  const MAX_STEP_SECONDS = 0.1;
  // The settled glow drifts slowly, so it is drawn at about 30 frames a second, not every refresh
  const AMBIENT_FRAME_MILLISECONDS = 30;
  const TRIANGLE_VERTICES = 3;
  const DARK_QUERY = "(prefers-color-scheme: dark)";
  const CONNECTING_STATUSES = new Set<string>([LiveStatus.CONNECTING, LiveStatus.RECONNECTING, LiveStatus.RESUMING]);

  const reducedMotion = mediaQuery(REDUCED_MOTION_QUERY);
  const dark = mediaQuery(DARK_QUERY);

  // The stage of the session, as Gemini Live on Android tells them apart
  const stage = $derived.by(() => {
    if (CONNECTING_STATUSES.has(view.status)) {
      return BorealisStage.THINKING;
    }

    const isVoiceFollowed = view.glow.mode === GlowMode.LEVEL;
    if (isVoiceFollowed && !voice.isUser) {
      return BorealisStage.RESPONDING;
    }

    const isListening = isVoiceFollowed || view.status === LiveStatus.LISTENING;
    if (isListening) {
      return BorealisStage.LISTENING;
    }

    return BorealisStage.STARTING;
  });

  const look = $derived(
    borealisLook({
      stage,
      isDark: dark.matches
    })
  );

  const isRunning = $derived(view.isShown || alpha > 0);

  const motion = new BorealisMotion(borealisLook({
    stage: BorealisStage.STARTING,
    isDark: dark.matches
  }));
  const uniforms = createBorealisUniforms();
  let context: Direct3DContext | undefined;
  let pipeline: RenderPipeline | undefined;

  function draw() {
    if (!context || !pipeline) {
      return;
    }

    const { width, height, scale } = context.size;
    packBorealisUniforms({
      uniforms,
      frame: {
        motion,
        width,
        height,
        scale,
        surface: dark.matches ? SURFACE_COLORS.dark : SURFACE_COLORS.light,
        alpha,
        leftInset: leftInsetAt(performance.now())
      }
    });
    context.render({
      draws: [{
        pipeline,
        vertexCount: TRIANGLE_VERTICES,
        uniforms
      }]
    });
  }

  $effect(() => {
    motion.target(look);
  });

  $effect(() => {
    if (view.isShown) {
      motion.restartIntro();
    }
  });

  // One frame a display refresh while the pill shows or fades
  $effect(() => {
    if (!isRunning) {
      return;
    }

    let lastTime: number | undefined;
    let frameId = 0;
    let drawnAlpha = Number.NaN;
    let drawnInset = Number.NaN;
    function onFrame(time: number) {
      frameId = requestAnimationFrame(onFrame);

      // Only the slow ambient clock moves (nothing fading, folding, blending or following the voice):
      // draw every other refresh, steps accumulate so the clock keeps its pace
      const inset = leftInsetAt(time);
      const isSteady = motion.isSettled && alpha === drawnAlpha && inset === drawnInset;
      const isSkipped = isSteady && lastTime !== undefined && time - lastTime < AMBIENT_FRAME_MILLISECONDS;
      if (isSkipped) {
        return;
      }

      drawnAlpha = alpha;
      drawnInset = inset;
      const seconds = lastTime === undefined ? 0 : Math.min((time - lastTime) / MILLISECONDS_PER_SECOND, MAX_STEP_SECONDS);
      lastTime = time;
      motion.step({
        seconds,
        voiceLevel: voice.loudness,
        isStill: reducedMotion.matches
      });
      draw();
    }

    frameId = requestAnimationFrame(onFrame);
    return () => cancelAnimationFrame(frameId);
  });

  function attachPanel(panel: object) {
    context = createDirect3DContext({ panel });
    pipeline = context.createRenderPipeline({
      code: BOREALIS_SHADER,
      blend: false
    });
    // Drawing reads the fade; untracked, so a fade doesn't remake the panel's context every frame
    untrack(draw);
    return () => {
      context?.destroy();
      context = undefined;
      pipeline = undefined;
    };
  }

  function resize() {
    context?.configure();
    draw();
  }
</script>

<SwapChainPanel
  {@attach attachPanel}
  isHitTestVisible={false}
  onsizechanged={resize}
/>
