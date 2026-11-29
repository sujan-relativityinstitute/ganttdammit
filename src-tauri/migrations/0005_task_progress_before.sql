-- Progress before the done checkbox was ticked; restored when unticked.
ALTER TABLE tasks ADD COLUMN progress_before REAL;
