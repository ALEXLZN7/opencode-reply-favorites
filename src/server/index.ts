// The GUI tsconfig maps the bare package name to the window API.
import { Plugin } from "@opencode/plugin/promise/index"

export default Plugin.define({
  id: "reply-favorites",
  setup() {
    console.log("[reply-favorites] ready")
  },
})
