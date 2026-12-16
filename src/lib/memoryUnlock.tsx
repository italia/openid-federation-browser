import React, { createContext, useCallback, useContext, useState } from "react";

const UNLOCK_KEY = "ofb.unlockMemoryDiscovery";

const readUnlocked = () => {
  try {
    return sessionStorage.getItem(UNLOCK_KEY) === "1";
  } catch {
    return false;
  }
};

const writeUnlocked = (value: boolean) => {
  try {
    if (value) sessionStorage.setItem(UNLOCK_KEY, "1");
    else sessionStorage.removeItem(UNLOCK_KEY);
  } catch {
    /* storage unavailable */
  }
};

type MemoryUnlockValue = {
  unlocked: boolean;
  setUnlocked: (value: boolean) => void;
};

const MemoryUnlockContext = createContext<MemoryUnlockValue | undefined>(
  undefined,
);

export const MemoryUnlockProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [unlocked, setUnlockedState] = useState(readUnlocked);

  const setUnlocked = useCallback((value: boolean) => {
    writeUnlocked(value);
    setUnlockedState(value);
  }, []);

  return (
    <MemoryUnlockContext.Provider value={{ unlocked, setUnlocked }}>
      {children}
    </MemoryUnlockContext.Provider>
  );
};

export const useMemoryUnlock = () => {
  const value = useContext(MemoryUnlockContext);
  if (!value) {
    throw new Error("useMemoryUnlock must be used within MemoryUnlockProvider");
  }
  return value;
};
