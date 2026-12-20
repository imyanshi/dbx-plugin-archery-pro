on run argv
    set suggestedName to item 1 of argv
    set baseFolder to POSIX file (item 2 of argv)
    try
        set destination to choose file name with prompt "Archery" default name suggestedName default location baseFolder
        return POSIX path of destination
    on error number -128
        return ""
    end try
end run
