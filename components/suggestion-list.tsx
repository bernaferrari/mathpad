import React, { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Hash, List, Type, Braces } from 'lucide-react'

export const SuggestionList = forwardRef((props: any, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0)

  const selectItem = (index: number) => {
    const item = props.items[index]
    if (item) {
      props.command({ id: item.name })
    }
  }

  const upHandler = () => {
    setSelectedIndex(((selectedIndex + props.items.length) - 1) % props.items.length)
  }

  const downHandler = () => {
    setSelectedIndex((selectedIndex + 1) % props.items.length)
  }

  const enterHandler = () => {
    selectItem(selectedIndex)
  }

  useEffect(() => setSelectedIndex(0), [props.items])

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }: { event: KeyboardEvent }) => {
      if (event.key === 'ArrowUp') {
        upHandler()
        return true
      }
      if (event.key === 'ArrowDown') {
        downHandler()
        return true
      }
      if (event.key === 'Enter') {
        enterHandler()
        return true
      }
      return false
    },
  }))

  return (
    <div className="bg-popover border border-border rounded-lg shadow-xl overflow-hidden min-w-[180px]">
      <CommandList className="max-h-[300px]">
        {props.items.length > 0 ? (
          <CommandGroup heading="Methods">
            {props.items.map((item: any, index: number) => (
              <CommandItem
                key={index}
                onSelect={() => selectItem(index)}
                className={selectedIndex === index ? 'bg-accent text-accent-foreground' : ''}
              >
                <div className="flex items-center gap-2 w-full">
                  {item.type === 'number' && <Hash className="w-3 h-3 text-blue-500" />}
                  {item.type === 'array' && <List className="w-3 h-3 text-green-500" />}
                  {item.type === 'string' && <Type className="w-3 h-3 text-orange-500" />}
                  {item.type === 'object' && <Braces className="w-3 h-3 text-purple-500" />}
                  <span className="font-mono text-sm">{item.name}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">{item.description}</span>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : (
          <div className="p-2 text-xs text-muted-foreground">No suggestions</div>
        )}
      </CommandList>
    </div>
  )
})

SuggestionList.displayName = 'SuggestionList'
