<script lang="ts">
  import logo from "@/ui/caption/panels/connect/steps/google-logo.svg?raw";
  import { Image } from "winui-svelte/components";

  const SIZE = 18;
  // winui-svelte tells an SVG from its bytes and draws it as one
  const source = new TextEncoder().encode(logo);
</script>

<!-- Decoration: the button beside it carries the name -->
<Image automationAccessibilityView="Raw" height={SIZE} {source} stretch="Uniform" verticalAlignment="Center" width={SIZE} />
