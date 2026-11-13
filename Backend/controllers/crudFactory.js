const { StatusCodes } = require('http-status-codes');
const { NotFoundError, BadRequestError } = require('../errors');

/**
 * Builds standard list / get / create / update / remove handlers for a model.
 * Updates load the document and call save() so schema hooks (calculated fields, validation) always run.
 *
 * opts.listKey      key for the list response, e.g. "machines"
 * opts.itemKey      key for single-item responses, e.g. "machine"
 * opts.label        human label used in messages, e.g. "Machine"
 * opts.sort         default sort
 * opts.populate     populate spec for list/get
 * opts.prepare      async (body, existingDoc|null) => body   (compute / validate before save)
 * opts.afterSave    async (doc) => void
 * opts.beforeDelete async (doc) => void   (throw BadRequestError to block)
 */
module.exports = function crud(Model, opts) {
    const { listKey, itemKey, label, sort = { createdAt: -1 }, populate, prepare, afterSave, beforeDelete } = opts;

    const withPopulate = (q) => (populate ? q.populate(populate) : q);

    const list = async (req, res) => {
        const docs = await withPopulate(Model.find().sort(sort));
        res.status(StatusCodes.OK).json({ [listKey]: docs, count: docs.length });
    };

    const get = async (req, res) => {
        const doc = await withPopulate(Model.findById(req.params.id));
        if (!doc) throw new NotFoundError(`${label} not found`);
        res.status(StatusCodes.OK).json({ [itemKey]: doc });
    };

    const create = async (req, res) => {
        if (!req.body || typeof req.body !== 'object') throw new BadRequestError('Request body is required');
        const body = prepare ? await prepare({ ...req.body }, null) : req.body;
        const doc = await Model.create(body);
        if (afterSave) await afterSave(doc);
        res.status(StatusCodes.CREATED).json({ message: `${label} saved`, [itemKey]: doc });
    };

    const update = async (req, res) => {
        const doc = await Model.findById(req.params.id);
        if (!doc) throw new NotFoundError(`${label} not found`);
        const body = { ...req.body };
        delete body._id;
        delete body.createdAt;
        delete body.updatedAt;
        const prepared = prepare ? await prepare(body, doc) : body;
        doc.set(prepared);
        await doc.save();
        if (afterSave) await afterSave(doc);
        res.status(StatusCodes.OK).json({ message: `${label} updated`, [itemKey]: doc });
    };

    const remove = async (req, res) => {
        const doc = await Model.findById(req.params.id);
        if (!doc) throw new NotFoundError(`${label} not found`);
        if (beforeDelete) await beforeDelete(doc);
        await doc.deleteOne();
        res.status(StatusCodes.OK).json({ message: `${label} deleted` });
    };

    return { list, get, create, update, remove };
};
