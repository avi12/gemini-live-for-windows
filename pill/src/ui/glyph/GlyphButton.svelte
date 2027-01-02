<script lang="ts">
  import { GlyphButtonKind } from "@/ui/glyph/glyph-button.ts";
  import type { Glyph } from "@/ui/glyph/glyphs.ts";
  import GlyphFace from "@/ui/glyph/GlyphFace.svelte";
  import { trackPart } from "@/ui/window/places.svelte.ts";
  import type { PillPart } from "@/ui/window/places.svelte.ts";
  import type { Snippet } from "svelte";
  import { Button } from "winui-svelte/components";

  interface Props {
    // A font glyph; or `icon`, drawn in its place
    glyph?: Glyph;
    icon?: Snippet | undefined;
    glyphSize: number;
    kind: GlyphButtonKind;
    part: PillPart;
    column: number;
    label: string;
    toolTip?: string | undefined;
    isMuted?: boolean;
    isHitTestVisible?: boolean;
    isEnabled?: boolean;
    onpress?: () => void;
    flyout?: Snippet | undefined;
  }

  const props: Props = $props();

  const buttonClass = $derived.by(() => {
    const isBare = props.kind === GlyphButtonKind.BARE;
    if (isBare) {
      return "live-round-button live-bare-button";
    }

    const isAccent = props.kind === GlyphButtonKind.ACCENT;
    if (isAccent) {
      return "live-round-button live-accent-round";
    }

    return "live-round-button";
  });

  const flyoutProps = $derived(props.flyout === undefined ? {} : { flyout: props.flyout });

  function ignorePress() {}
</script>

<Button
  class={buttonClass}
  {@attach trackPart(props.part)}
  automationId="pill-{props.part}"
  automationName={props.label}
  {...flyoutProps}
  gridColumn={props.column}
  horizontalContentAlignment="Stretch"
  isEnabled={props.isEnabled ?? true}
  isHitTestVisible={props.isHitTestVisible ?? true}
  onclick={props.onpress ?? ignorePress}
  toolTip={props.toolTip}
  verticalAlignment="Center"
  verticalContentAlignment="Stretch"
>
  <GlyphFace
    glyph={props.glyph}
    glyphSize={props.glyphSize}
    icon={props.icon}
    isMuted={props.isMuted === true}
    kind={props.kind}
  />
</Button>
