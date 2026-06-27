import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useState,
} from "react";
import { Extension } from "@tiptap/core";
import Suggestion from "@tiptap/suggestion";
import { ReactRenderer } from "@tiptap/react";
import tippy from "tippy.js";
import {
  AlignLeft,
  BarChart,
  Calculator,
  Grid3X3,
  HelpCircle,
  Sliders,
  Table,
} from "lucide-react";

/* --- COMMAND LIST COMPONENT --- */

const CommandList = forwardRef((props: any, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const selectItem = (index: number) => {
    const item = props.items[index];
    if (item) {
      props.command(item);
    }
  };

  useEffect(() => setSelectedIndex(0), [props.items]);

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }: { event: KeyboardEvent }) => {
      if (event.key === "ArrowUp") {
        setSelectedIndex(
          (selectedIndex + props.items.length - 1) % props.items.length,
        );
        return true;
      }
      if (event.key === "ArrowDown") {
        setSelectedIndex((selectedIndex + 1) % props.items.length);
        return true;
      }
      if (event.key === "Enter") {
        selectItem(selectedIndex);
        return true;
      }
      return false;
    },
  }));

  return (
    <div className="z-50 min-w-[200px] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95">
      <div className="p-1">
        {props.items.length ? (
          props.items.map((item: any, index: number) => (
            <button
              key={index}
              onClick={() => selectItem(index)}
              className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none ${
                index === selectedIndex
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent hover:text-accent-foreground"
              }`}
            >
              <item.icon className="h-4 w-4" />
              <span>{item.title}</span>
            </button>
          ))
        ) : (
          <div className="px-2 py-1.5 text-sm text-muted-foreground">
            No results
          </div>
        )}
      </div>
    </div>
  );
});

CommandList.displayName = "CommandList";

/* --- COMMAND ITEMS --- */

const ITEMS = [
  {
    title: "Chart",
    icon: BarChart,
    snippet: "plot([1, 2, 3]) ",
  },
  {
    title: "Matrix",
    icon: Grid3X3,
    snippet: "[[1, 0], [0, 1]] ",
  },
  {
    title: "Slider",
    icon: Sliders,
    snippet: "slider(0, 100, 50) ",
  },
  {
    title: "Table",
    icon: Table,
    snippet: "dataframe([{a:1}, {a:2}]) ",
  },
  {
    title: "Function",
    icon: Calculator,
    snippet: "f(x) = x^2 ",
  },
  {
    title: "Starlark cell",
    icon: AlignLeft,
    snippet: "",
    starlarkCell: true,
  },
  {
    title: "Linear Reg",
    icon: AlignLeft,
    snippet: "linreg([1,2,3], [2,4,6]) ",
  },
  {
    title: "Mortgage",
    icon: Calculator,
    snippet:
      "// Mortgage\nP=300000\nr=0.04/12\nn=360\nM = P*(r*(1+r)^n)/((1+r)^n - 1) ",
  },
  {
    title: "Startup ROI",
    icon: BarChart,
    snippet: "// Startup\nLTV=500\nCAC=100\nROI=(LTV-CAC)/CAC ",
  },
  {
    title: "Physics",
    icon: Sliders,
    snippet: "// Motion\nv0=10\na=9.8\nt=5\nd=v0*t + 0.5*a*t^2 ",
  },
  {
    title: "Help",
    icon: HelpCircle,
    snippet: "// Try typing /chart or /matrix ",
  },
];

/* --- EXTENSION CONFIG --- */

export const SlashCommands = Extension.create({
  name: "slash-commands",

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        char: "/",
        command: ({ editor, range, props }) => {
          const chain = editor.chain().focus().deleteRange(range);
          if (props.starlarkCell) {
            chain
              .insertContent({
                type: "codeBlock",
                attrs: { language: "starlark" },
                content: [{ type: "text", text: "x = 10\nx * 2" }],
              })
              .run();
            return;
          }
          chain.insertContent(props.snippet).run();
        },
        items: ({ query }) => {
          return ITEMS.filter((item) =>
            item.title.toLowerCase().startsWith(query.toLowerCase()),
          );
        },
        render: () => {
          let component: any;
          let popup: any;

          return {
            onStart: (props) => {
              component = new ReactRenderer(CommandList, {
                props,
                editor: props.editor,
              });

              if (!props.clientRect) return;

              popup = tippy("body", {
                getReferenceClientRect: props.clientRect as any,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: "manual",
                placement: "bottom-start",
              });
            },
            onUpdate: (props) => {
              component.updateProps(props);
              if (!props.clientRect) return;
              popup[0].setProps({
                getReferenceClientRect: props.clientRect,
              });
            },
            onKeyDown: (props) => {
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
      }),
    ];
  },
});
