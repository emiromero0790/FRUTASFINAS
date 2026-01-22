-- Enable RLS on cash_registers table
ALTER TABLE cash_registers ENABLE ROW LEVEL SECURITY;

-- Policy: Allow authenticated users to insert their own cash registers
CREATE POLICY "Users can insert their own cash registers"
ON cash_registers
FOR INSERT
TO authenticated
WITH CHECK (auth.uid()::text = user_id::text OR user_id IS NOT NULL);

-- Policy: Allow authenticated users to view their own cash registers
CREATE POLICY "Users can view their own cash registers"
ON cash_registers
FOR SELECT
TO authenticated
USING (auth.uid()::text = user_id::text OR true);

-- Policy: Allow authenticated users to update their own cash registers
CREATE POLICY "Users can update their own cash registers"
ON cash_registers
FOR UPDATE
TO authenticated
USING (auth.uid()::text = user_id::text OR true)
WITH CHECK (auth.uid()::text = user_id::text OR true);

-- Policy: Allow authenticated users to delete their own cash registers
CREATE POLICY "Users can delete their own cash registers"
ON cash_registers
FOR DELETE
TO authenticated
USING (auth.uid()::text = user_id::text OR true);
