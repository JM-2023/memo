-- Sealed images move from base64 text to the bytes themselves, a quarter
-- smaller. A row holds one form or the other: `data` (and `thumb`, when there
-- is a preview) with '' in data_base64, or, while `data` is NULL, the text the
-- release before this one wrote. That release keeps working on this schema for
-- the rows it writes; later ones convert those rows a few at a time, so both
-- forms stay readable.
ALTER TABLE memo_images ADD COLUMN data BLOB;
ALTER TABLE memo_images ADD COLUMN thumb BLOB;

-- The rows still in base64. Every sync asks whether there are any, which no
-- longer touches a single image once this is empty. The condition is on `data`
-- alone because a row's column count answers it, so building the index does not
-- read the images either.
CREATE INDEX idx_memo_images_base64 ON memo_images (id) WHERE data IS NULL;
