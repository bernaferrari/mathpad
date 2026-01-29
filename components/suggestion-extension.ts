import Mention from "@tiptap/extension-mention";
import { ReactRenderer } from "@tiptap/react";
import tippy from "tippy.js";
import { SuggestionList } from "./suggestion-list";

export const SuggestionExtension = Mention.extend({
  name: "autocomplete",
}).configure({
  HTMLAttributes: {
    class: "suggestion",
  },
  suggestion: {
    char: "@",
    command: ({ editor, range, props }) => {
      // Insert plain text instead of mention node if desired
      // For variables, maybe we want a reference?
      // Let's insert plain text for now to keep math valid.
      editor
        .chain()
        .focus()
        .insertContentAt(range, props.id + " ")
        .run();
    },
    render: () => {
      let component: any;
      let popup: any;

      return {
        onStart: (props: any) => {
          component = new ReactRenderer(SuggestionList, {
            props,
            editor: props.editor,
          });

          if (!props.clientRect) {
            return;
          }

          popup = tippy("body", {
            getReferenceClientRect: props.clientRect,
            appendTo: () => document.body,
            content: component.element,
            showOnCreate: true,
            interactive: true,
            trigger: "manual",
            placement: "bottom-start",
          });
        },

        onUpdate: (props: any) => {
          component.updateProps(props);

          if (!props.clientRect) {
            return;
          }

          popup[0].setProps({
            getReferenceClientRect: props.clientRect,
          });
        },

        onKeyDown: (props: any) => {
          if (props.event.key === "Escape") {
            popup[0].hide();

            return true;
          }

          return component.ref?.onKeyDown(props);
        },

        onExit: () => {
          popup[0].destroy();
          component.destroy();
        },
      };
    },
  },
});
