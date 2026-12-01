import * as React from "react";
import { ADDON_ID, getAddonHost } from "./host";
import { AiDrawer } from "./AiDrawer";

const host = getAddonHost();
const reactRuntime = host.react as typeof React;

host.register(ADDON_ID, reactRuntime.version, [
  {
    slot: "ai.drawer",
    order: 10,
    render: (context) => React.createElement(AiDrawer, { context }),
  },
]);
